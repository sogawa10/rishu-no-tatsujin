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
      { ...key(102), 理由: 'Aの不足を補う' },
      // 上限まで修得したBの科目を加えても不足は減らない
      { ...key(103), 理由: '空きコマに入る' },
    ],
  )
})

test('時間割の作成と確認は，理由付きの追加候補の一覧を返す', () => {
  const database = [course(101, 'A', '1a', ['月', [1]])]
  const args = [database, config, '学部', true, [], [], 2, '4月']
  const expected = [{ ...key(101), 理由: '登録必須' }]
  assert.deepEqual(planTimetable(...args).追加候補の一覧, expected)
  assert.deepEqual(checkTimetable(...args).追加候補の一覧, expected)
  assert.deepEqual(planTimetable(...args, '月').追加候補の一覧, [])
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
    for (const { 理由 } of 追加候補の一覧) {
      assert.match(理由, /^(登録必須|空きコマに入る|(?!undefined).+の不足を補う)$/u, affiliation)
      assert.doesNotMatch(理由, /・/u, affiliation)
    }
  }
})
