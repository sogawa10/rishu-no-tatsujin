import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createServer } from 'vite'

let vite
let loadData
let getShortage
let getCandidateCourses
let planTimetable
let checkTimetable

// import.meta.glob を使う courseData.js を読み込むため，Vite を通して実際のモジュールを使う
before(async () => {
  vite = await createServer({
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  ;({ loadData } = await vite.ssrLoadModule('/src/logic/courseData.js'))
  ;({ getShortage } = await vite.ssrLoadModule('/src/logic/credits.js'))
  ;({ getCandidateCourses, planTimetable, checkTimetable } =
    await vite.ssrLoadModule('/src/logic/planner.js'))
})
after(async () => {
  await vite?.close()
})

const key = (科目コード, クラス = null) => ({ 科目コード, クラス })
const config = {
  annual_credit_cap: 48,
  term_credit_cap: 30,
  term_credit_min: 2,
  label_thresholds: {
    min_students: 20,
    difficult_f_rate: 25,
    recommend_a_rate: 30,
    recommend_f_rate: 10,
  },
  requirements: {
    id: '合計',
    min_credits: 12,
    children: [
      {
        id: '選択',
        match: { 科目区分1: '選択' },
        min_credits: 8,
        children: [
          {
            id: 'A',
            match: { 科目区分2: 'A' },
            min_credits: 4,
            children: [
              { id: '1a', match: { 科目区分3: '1a' }, min_credits: 2, must_register: true },
              { id: '2', match: { 科目区分3: '2' }, min_credits: null },
            ],
          },
          { id: 'B', match: { 科目区分2: 'B' }, min_credits: 2, max_credits: 2 },
        ],
      },
    ],
  },
}
const labels = {
  おすすめ: { 登録者数: 50, 得点分布: { A: 60, F: 0 } },
  高難易度: { 登録者数: 50, 得点分布: { A: 10, F: 40 } },
}
const course = (科目コード, 科目区分2, 科目区分3, slot, label, overrides = {}) => ({
  ...key(科目コード),
  科目名: `科目${科目コード}`,
  配当年次: 2,
  単位: 2,
  科目区分1: '選択',
  科目区分2,
  科目区分3,
  科目区分4: null,
  開講期間: '春',
  開講コマ: [slot],
  ...labels[label],
  ...overrides,
})

test('追加候補に，登録必須・一番下の区分の不足・空きコマの理由を付ける', () => {
  const database = [
    course(101, 'A', '1a', ['月', [1]]),
    course(102, 'A', '2', ['火', [1]]),
    course(103, 'B', null, ['水', [1]]),
    course(104, 'B', null, ['木', [1]]),
  ]
  const records = [{ ...key(104), 学年: 1, 学期: '春', 修得状況: '修得' }]
  const { 不足単位表 } = getShortage(database, config, records, [])
  const freeSlots = ['月', '火', '水'].map((開講曜日) => ({ 開講曜日, 開講講時: 1 }))
  assert.deepEqual(
    getCandidateCourses(
      database,
      config,
      '学部',
      true,
      records,
      [],
      不足単位表,
      '春',
      freeSlots,
      2,
    ),
    [
      { ...key(101), 理由: '登録必須' },
      // 区分2に不足はないため，その上のAの不足とする
      { ...key(102), 理由: '選択・Aの不足を補う' },
      // 上限まで修得したBの科目を加えても不足は減らない
      { ...key(103), 理由: '空きコマに入る' },
    ],
  )
})

test('不足が合計だけに残る場合は，卒業・修了に必要な単位を補う理由にする', () => {
  const database = [course(101, 'A', '2', ['月', [1]])]
  const totalOnly = {
    ...config,
    requirements: { id: '合計', min_credits: 4, children: [{ id: '選択', match: {} }] },
  }
  for (const [program, hasAssignedYear, reason] of [
    ['学部', true, '卒業に必要な単位を補う'],
    ['大学院', false, '修了に必要な単位を補う'],
  ]) {
    const { 追加候補の一覧 } = planTimetable(
      database,
      totalOnly,
      program,
      hasAssignedYear,
      [],
      [],
      2,
      '4月',
    )
    assert.deepEqual(追加候補の一覧, [{ ...key(101), 理由: reason }])
  }
})

test('時間割の作成と確認は，理由付きの追加候補の一覧を返す', () => {
  const database = [course(101, 'A', '1a', ['月', [1]])]
  const args = [database, config, '学部', true, [], [], 2, '4月']
  const expected = [{ ...key(101), 理由: '登録必須' }]
  assert.deepEqual(planTimetable(...args).追加候補の一覧, expected)
  assert.deepEqual(checkTimetable(...args).追加候補の一覧, expected)
  assert.deepEqual(planTimetable(...args, '月').追加候補の一覧, [])
})

test('空ける学期を指定すると，その学期の科目だけを外し，その学期の追加候補だけを返す', () => {
  const both = (code, day) => [
    course(code, 'A', '2', [day, [1]]),
    course(code + 1, 'A', '2', [day, [1]], undefined, { 開講期間: '秋' }),
  ]
  const database = [...both(301, '金'), ...both(303, '火'), ...both(305, '金')]
  const records = [
    { ...key(301), 学年: 2, 学期: '春', 修得状況: '履修中' },
    { ...key(302), 学年: 2, 学期: '秋', 修得状況: '履修中' },
  ]
  const plan = (term, month = '4月') => {
    const result = planTimetable(
      database,
      config,
      '学部',
      true,
      records,
      [],
      2,
      month,
      '金',
      ...(term === undefined ? [] : [term]),
    )
    return [result.外す科目の一覧, result.追加候補の一覧].map((rows) =>
      rows.map(({ 科目コード }) => 科目コード),
    )
  }
  assert.deepEqual(plan('春'), [[301], [303]])
  assert.deepEqual(plan('秋'), [[302], [304]])
  assert.deepEqual(plan(null), [
    [301, 302],
    [303, 304],
  ])
  assert.deepEqual(plan(undefined), plan(null))
  assert.deepEqual(plan(null, '9月'), [[302], [304]])
})

test('代替候補に，同じコマか空きコマに入る理由を付ける', () => {
  const database = [
    course(201, 'A', '2', ['月', [1]], '高難易度'),
    course(202, 'A', '2', ['月', [1]], 'おすすめ'),
    course(203, 'A', '2', ['火', [1]], 'おすすめ'),
    course(204, 'A', '2', ['月', [1]], 'おすすめ', { 開講期間: '秋' }),
    course(205, 'A', '1a', ['水', [1]], 'おすすめ'),
    course(206, 'A', '2', ['木', [1]]),
  ]
  const records = [{ ...key(201), 学年: 2, 学期: '春', 修得状況: '履修中' }]
  assert.deepEqual(checkTimetable(database, config, '学部', true, records, [], 2, '4月').代替案, [
    {
      高難易度の科目: key(201),
      代替候補の一覧: [
        { ...key(202), 理由: '同じ区分（選択・A・2）で，同じコマに入る' },
        { ...key(203), 理由: '同じ区分（選択・A・2）で，空きコマに入る' },
        { ...key(204), 理由: '同じ区分（選択・A・2）で，空きコマに入る' },
      ],
    },
  ])
})

test('実DBの3学科・専攻で，すべての追加候補に理由が付く', () => {
  for (const affiliation of [
    'インテリジェント情報工学科',
    '情報システムデザイン学科',
    '情報工学専攻',
  ]) {
    const { データベース, 設定ファイル, 課程, 配当年次の有無 } = loadData(affiliation)
    const { 追加候補の一覧 } = planTimetable(
      データベース,
      設定ファイル,
      課程,
      配当年次の有無,
      [],
      [],
      2,
      '4月',
    )
    assert.ok(追加候補の一覧.length > 0, affiliation)
    const { 不足単位表 } = getShortage(データベース, 設定ファイル, [], [])
    const reasons = [
      '登録必須',
      '空きコマに入る',
      `${課程 === '大学院' ? '修了' : '卒業'}に必要な単位を補う`,
      ...不足単位表.slice(0, -1).map(({ 区分 }) => `${区分}の不足を補う`),
    ]
    for (const { 理由 } of 追加候補の一覧) assert.ok(reasons.includes(理由), 理由)
  }
})
