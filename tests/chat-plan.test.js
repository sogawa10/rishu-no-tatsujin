// チャット：時間割の作成・確認，曜日を空ける，不足単位数の質問，時間割案の登録（機能4）
import { describe, expect, test } from 'vitest'
import { nextTick } from 'vue'
import { loadData } from '../src/logic/courseData.js'
import { getShortage } from '../src/logic/credits.js'
import { checkTimetable, getCandidateCourses, planTimetable } from '../src/logic/planner.js'
import { GRADUATE, INTELLIGENT, PROGRAMS, startApp, SYSTEM_DESIGN } from './helpers.js'

const titles = ({ 表 }) => 表.map(({ 表題 }) => 表題)
const table = ({ 表 }, title) => 表.find(({ 表題 }) => 表題 === title)
const names = ({ 行 }) => 行.map(([name]) => name)

const STARTS = PROGRAMS.flatMap((program) =>
  (program === GRADUATE ? [1, 2] : [1, 2, 3, 4]).flatMap((year) =>
    ['4月', '9月'].map((month) => [program, year, month]),
  ),
)

describe('時間割の作成（機能4①）', () => {
  test.each(STARTS)('%s %i年%sの案を，そのまま時間割に登録できる', async (program, year, month) => {
    const page = await startApp(program, year, month)
    const before = page.shortage()
    const reply = await page.ask('今年の時間割を組んで')
    expect(titles(reply)).toEqual(['追加候補'])

    const goal = program === GRADUATE ? '修了' : '卒業'
    const [, from, to] = reply.文.match(
      new RegExp(`${goal}までの不足単位数は(\\d+)単位から(\\d+)単位になります．$`, 'u'),
    )
    expect(Number(from)).toBe(before)

    const { 列, 行 } = reply.表[0]
    expect(列).toEqual(['科目名', '開講期間', '開講コマ', '理由'])
    expect(行.length).toBeGreaterThan(0)
    const categories = Object.keys((await page.ask('あと何単位？')).表[0].区分)
    const reasons = [
      ...(program === INTELLIGENT ? ['登録必須'] : []),
      ...(program === GRADUATE ? [] : ['空きコマに入る']),
      `${goal}に必要な単位を補う`,
      ...categories.map((category) => `${category}の不足を補う`),
    ]
    for (const [, term, , reason] of 行) {
      expect(month === '9月' ? ['秋'] : ['春', '秋']).toContain(term)
      expect(reasons).toContain(reason)
    }

    // すべて登録でき，不足単位数が案のとおりになる
    expect(await page.registerPlan(reply)).toBe(`${行.length}件を時間割に登録しました．`)
    expect(page.shortage()).toBe(Number(to))
    for (const term of month === '9月' ? ['秋'] : ['春', '秋']) {
      await page.tab(term).trigger('click')
      if (program === GRADUATE) continue
      const [, registered, cap] = page
        .credits()
        .match(/(\d+)／(\d+)/u)
        .map(Number)
      expect(registered).toBeLessThanOrEqual(cap)
    }
  })

  test('登録必須の区分の科目を最初に示す', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    await page.remove('ＣプログラミングⅠ')
    const reply = await page.ask('今年の時間割を組んで')
    expect(reply.表[0].行[0]).toEqual(['ＣプログラミングⅠ', '春', '金4・5', '登録必須'])
    expect(reply.表[0].行のラベル[0]).toBe('おすすめ')
  })

  test('大学院は，修了に必要な単位数に達するまでの科目だけを示す', async () => {
    const page = await startApp(GRADUATE, 1, '4月')
    const reply = await page.ask('今年の時間割を組んで')
    // 選択の科目だけで30－8＝22単位を補う（1科目2単位）
    expect(reply.表[0].行).toHaveLength(11)
    expect(reply.文).toContain('30単位から8単位になります')
  })

  test('追加する科目がなければ，登録ボタンを表示しない', async () => {
    const page = await startApp(INTELLIGENT, 3, '4月')
    await page.registerPlan(await page.ask('時間割を組んで'))
    const reply = await page.ask('時間割を組んで')
    expect(reply.表[0].行).toEqual([])
    expect(reply.文).toBe('今年度の時間割案です．\nこの案で追加・除外する科目はありません．')
    expect(reply.登録ボタン).toBeNull()
  })
})

describe('時間割案の登録', () => {
  test.each(['この案で登録して', '登録して', 'これで登録お願いします'])(
    '「%s」と送ると，一番新しい案を登録する',
    async (request) => {
      const page = await startApp(INTELLIGENT, 1, '4月')
      expect((await page.ask(request)).文).toBe(
        '登録できる時間割案がありません．先に時間割案の作成を依頼してください．',
      )
      await page.ask('今年の時間割を組んで')
      await page.remove('コンピュータネットワーク')
      const { 行 } = (await page.ask('今年の時間割を組んで')).表[0]
      expect(行.map(([name]) => name)).toContain('コンピュータネットワーク')
      await page.ask('画像処理の概要は？')
      expect((await page.ask(request)).文).toBe(`${行.length}件を時間割に登録しました．`)
      expect(page.courseNames()).toContain('コンピュータネットワーク')
    },
  )

  test('登録できなかった科目は，理由とともに伝える', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    const reply = await page.ask('今年の時間割を組んで')
    const total = reply.表[0].行.length
    expect(names(reply.表[0])).toContain('情報メディア実習')
    await page.addManual('木', 1, { 科目名: '科目Ａ', 単位: 1, 科目区分1: '選択' })
    expect(await page.registerPlan(reply)).toBe(
      `${total - 1}件を時間割に登録しました．\n登録できなかった科目\n情報メディア実習：同じコマに登録済み`,
    )
    // もう一度押しても重複しない
    const count = page.store.records.length
    expect(await page.registerPlan(reply)).toMatch(/^0件を時間割に登録しました．/u)
    expect(page.store.records).toHaveLength(count)
  })

  // 画面から登録できる案には外す科目がないため，storeの関数で確かめる
  test('外す科目がある案は，外してから追加する', async () => {
    const page = await startApp(INTELLIGENT, 2, '4月')
    await page.addManual('木', 2, { 科目名: '科目Ａ', 単位: 2, 科目区分1: '選択' })
    const removal = { 科目コード: null, クラス: null, 科目名: '科目Ａ', 学期: '春' }
    page.store.registerPlan({
      追加する科目の一覧: [{ 科目コード: 11610162, クラス: null, 学期: '春' }],
      外す科目の一覧: [removal, removal],
      学年: 2,
      時期: '4月',
    })
    expect(page.store.messages.at(-1).内容.文).toBe(
      '1件を時間割に登録しました．\n1件を時間割から外しました．',
    )
    await nextTick()
    expect(page.cells()).toContain('木2 画像処理')
    expect(page.courseNames()).not.toContain('科目Ａ')
  })

  test.each([1, 2])('学期を%i回進めたあとは，前の案を登録できない', async (times) => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    await page.ask('今年の時間割を組んで')
    for (let i = 0; i < times; i++) await page.advance()
    const records = JSON.stringify(page.store.records)
    const notice =
      'この案は1年4月に作成した案のため登録できません．もう一度，時間割の作成を依頼してください．'
    expect(await page.registerPlan(page.replies().find(({ 登録ボタン }) => 登録ボタン))).toBe(
      notice,
    )
    expect((await page.ask('この案で登録して')).文).toBe(notice)
    expect(JSON.stringify(page.store.records)).toBe(records)
  })
})

describe('時間割の確認（機能4②）', () => {
  test('総評・不足単位表・追加候補を示す', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    const reply = await page.ask('この時間割で大丈夫？')
    expect(titles(reply)).toEqual(['不足単位表', '追加候補'])
    const count = table(reply, '追加候補').行.length
    expect(reply.文).toBe(
      'この時間割をすべて修得すると，卒業まであと111単位です' +
        '（必修 あと9単位，選択・A・Ⅰ・1a あと2単位，選択・A・Ⅰ・1d あと5単位）．' +
        `空きコマに入る追加候補が${count}件あり，高難易度の科目はありません．`,
    )
    expect(reply.登録ボタン).toBeNull()
  })

  test('合計のほかに不足が残る区分がなければ，内訳を示さない', async () => {
    const names = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ'].map((number) => `情報工学研究実験${number} クラス10`)
    const page = await startApp(GRADUATE, 2, '4月', { past: [['1年', ...names].join('\n')] })
    expect((await page.ask('この時間割で大丈夫？')).文).toMatch(
      /^この時間割をすべて修得すると，修了まであと22単位です．空きコマ/u,
    )
  })

  test('高難易度の科目に，同じ区分で空きコマに入るおすすめの科目を代替案として示す', async () => {
    const page = await startApp(INTELLIGENT, 2, '4月')
    await page.tab('秋').trigger('click')
    expect(await page.add('水', 1, '数値解析')).toBeNull()
    const reply = await page.ask('この時間割で大丈夫？')
    expect(reply.文).toContain('高難易度の科目が1件（数値解析）あります．')
    // 3年配当のコラボレーション工学は含めない
    const reason = '同じ区分（選択・A・Ⅱ）で，空きコマに入る'
    expect(table(reply, '代替案')).toMatchObject({
      列: ['元の科目', '代替候補', '理由'],
      行: [
        ['数値解析', 'ネットワーク応用', reason],
        ['数値解析', 'ヒューマンインタフェース', reason],
      ],
    })
  })

  test('元の科目と同じコマに入る代替案', async () => {
    const page = await startApp(SYSTEM_DESIGN, 2, '4月')
    expect(await page.add('火', 2, '数学の基礎Ⅰ')).toBeNull()
    const { 行 } = table(await page.ask('時間割を確認して'), '代替案')
    const reasons = Object.fromEntries(行.map(([, name, reason]) => [name, reason]))
    expect(reasons.システム情報学Ⅰ).toBe('同じ区分（選択・A・Ⅰ・2）で，同じコマに入る')
    expect(reasons.数学の基礎Ⅱ).toBe('同じ区分（選択・A・Ⅰ・2）で，空きコマに入る')
    // 登録済みの必修（水2）と重なる科目は含めない
    expect(reasons).not.toHaveProperty('コラボレーション工学')

    const graduate = await startApp(GRADUATE, 1, '4月')
    await graduate.add('水', 4, 'パターン認識特論')
    expect(table(await graduate.ask('時間割を確認して'), '代替案').行).toContainEqual([
      'パターン認識特論',
      'リスクマネジメント',
      '同じ区分（選択）で，同じコマに入る',
    ])
  })

  test('代わりになる科目がなければ，文で伝える', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    await page.tab('秋').trigger('click')
    expect(await page.add(null, null, '情報と社会')).toBeNull()
    const reply = await page.ask('この時間割で大丈夫？')
    expect(reply.文.split('\n').at(-1)).toBe('情報と社会の代わりになる科目はありません．')
    expect(titles(reply)).toEqual(['不足単位表', '追加候補'])
  })
})

describe('曜日を空ける（機能4③）', () => {
  test('その曜日の科目を外す案を示し，時間割は変えない', async () => {
    const page = await startApp(INTELLIGENT, 2, '4月')
    await page.add('木', 2, '画像処理')
    await page.addManual('木', 7, { 科目名: '科目Ａ', 単位: 2, 科目区分1: '選択' })
    const saved = JSON.stringify([page.store.records, page.store.manualCourses])

    const reply = await page.ask('木曜日を空けて')
    expect(reply.文.split('\n')).toEqual([
      '春学期と秋学期の木曜日を空ける案です．',
      '次の科目は必修または登録必須の区分のため外せません：情報工学実験Ⅰ，計算機ハードウェア',
    ])
    expect(titles(reply)).toEqual(['外す科目', '追加候補'])
    expect(table(reply, '外す科目').行).toEqual([
      ['画像処理', '春'],
      ['科目Ａ', '春'],
    ])
    for (const [, , slots] of table(reply, '追加候補').行) expect(slots).not.toContain('木')
    expect(reply.登録ボタン).toBeNull()
    expect(JSON.stringify([page.store.records, page.store.manualCourses])).toBe(saved)

    const spring = await page.ask('春学期の木曜日を空けて')
    expect(spring.文).toBe('春学期の木曜日を空ける案です．')
    expect(table(spring, '外す科目').行).toHaveLength(2)
    expect(table(spring, '追加候補').行.every(([, term]) => term === '春')).toBe(true)

    const autumn = await page.ask('秋の木曜を休みにしたい')
    expect(table(autumn, '外す科目').行).toEqual([])
    expect(autumn.文).toContain('情報工学実験Ⅰ，計算機ハードウェア')
  })

  test('9月は秋学期だけを対象とし，春学期は変更できないと伝える', async () => {
    const page = await startApp(INTELLIGENT, 2, '9月')
    expect((await page.ask('金曜を空けて')).文.split('\n')[0]).toBe(
      '秋学期の金曜日を空ける案です．',
    )
    expect(await page.ask('春学期の金曜を空けて')).toMatchObject({
      文: '9月のため，春学期の時間割は変更できません．',
      表: [],
    })
  })

  test('曜日と学期の書き方の違いを読み取る', async () => {
    const page = await startApp(INTELLIGENT, 4, '4月')
    for (const [question, terms, day] of [
      ['月曜日を空けて', '春学期と秋学期', '月'],
      ['火曜を空けてください', '春学期と秋学期', '火'],
      ['水曜を休みにしたい', '春学期と秋学期', '水'],
      ['こんにちは．木曜日 を 空けて', '春学期と秋学期', '木'],
      ['金曜日を空けて．あと何単位？', '春学期と秋学期', '金'],
      ['土曜を空けて，時間割を組んで', '春学期と秋学期', '土'],
      ['金曜日を空けた時間割を組んで', '春学期と秋学期', '金'],
      ['金曜を空けるように組んで', '春学期と秋学期', '金'],
      ['春の金曜を空けて', '春学期', '金'],
      ['秋学期は金曜を空けて', '秋学期', '金'],
      ['金曜を空けて．秋学期だけでいい', '秋学期', '金'],
      ['春学期はそのままで，秋学期の金曜を空けて', '秋学期', '金'],
      ['春の月曜は空けないで，秋の金曜を空けて', '秋学期', '金'],
      ['春学期と秋学期の金曜を空けて', '春学期と秋学期', '金'],
      ['春休み前の金曜を空けて', '春学期と秋学期', '金'],
      ['木曜日を空けてほしくない．金曜日を空けて', '春学期と秋学期', '金'],
    ]) {
      const [line] = (await page.ask(question)).文.split('\n')
      expect([question, line]).toEqual([question, `${terms}の${day}曜日を空ける案です．`])
    }
  })

  test('複数の曜日や日曜日は，1つだけ指定するよう求める', async () => {
    const page = await startApp(INTELLIGENT, 4, '4月')
    for (const question of [
      '月曜と水曜日を空けて',
      '火・木曜は休みにしたい',
      '日曜日を空けて，時間割を組んで',
      '土日を空けて',
      '月曜から水曜まで空けて',
      '月曜を空けて，金曜も空けて',
      '木曜日を空けて、金曜日もお願い！',
      '月曜か水曜を空けて',
      '木曜または金曜のどちらかを空けて',
      '金曜と土曜を空けた時間割を組んで',
    ]) {
      const reply = await page.ask(question)
      expect([question, reply.文]).toEqual([
        question,
        '空ける曜日は，月曜日から土曜日の中で1つだけ指定してください．',
      ])
    }
  })

  test('否定した依頼や，曜日でない「日」では案を作らない', async () => {
    const page = await startApp(INTELLIGENT, 4, '4月')
    for (const question of [
      '木曜日を空けてほしくない',
      'こんにちは．木曜を空けて欲しくはないです．',
      '木曜を空けてもらいたくありません',
      '木曜日は空けないでください',
      '木曜を休みにしたいわけではない',
      '金曜を空けたくはありません',
      '金曜を空ける必要がない',
      '金曜を空けるな',
      '今日を空けて',
      '4月を空けて',
      '１２日を空けるように組んで',
    ]) {
      const reply = await page.ask(question)
      expect([question, reply.表, reply.登録ボタン]).toEqual([question, [], null])
      expect(reply.文).not.toContain('空ける')
    }
  })
})

describe('質問の種類の判定', () => {
  test('科目名があれば，ほかの依頼より科目の回答を優先する', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    const reply = await page.ask('画像処理の難易度と概要を知りたい．時間割を組んで')
    expect(titles(reply)).toEqual(['得点分布', '成績評価基準'])
  })

  test.each([
    [
      ['不足単位表'],
      [
        '卒業まであと何単位必要？',
        'あと何単位？',
        '足りる？',
        '単位は足りる？',
        '単位足りてる？',
        'この時間割で単位足りてる？',
        '卒業できる？',
        '卒業まで単位が足りない？',
        '不足している単位はある？',
        'この時間割で大丈夫？ 卒業まであと何単位必要？',
      ],
    ],
    [
      ['不足単位表', '追加候補'],
      [
        'この時間割で大丈夫？',
        'この時間割で問題ない？',
        'この時間割で問題ないですか？',
        'この時間割でいける？',
        'この時間割でいい？',
        'この時間割で足りてる？',
        'これでいい？',
        'これでいいですか？',
        'これで問題ない？',
        '確認して',
        'こんばんは．確認して。',
        'この時間割で大丈夫？ 機械を学べる授業はある？',
      ],
    ],
    [
      ['追加候補'],
      [
        '今年の時間割を組んで',
        '時間割を作って',
        '時間割を考えて',
        '時間割を考えていただけますか？',
        '不足もあるので今年の時間割案を作って',
        'この時間割で大丈夫？ 卒業まであと何単位必要？ 時間割を組んで',
      ],
    ],
  ])('%j を返す言い方', async (expected, questions) => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    for (const question of questions) {
      expect([question, titles(await page.ask(question))]).toEqual([question, expected])
    }
  })

  test('大学院では「修了」で尋ねられる', async () => {
    const page = await startApp(GRADUATE, 1, '4月')
    for (const question of ['修了まであと何単位？', '修了できる？', '修了要件に足りない？']) {
      expect(titles(await page.ask(question))).toEqual(['不足単位表'])
    }
  })
})

// 実DBにない条件（週2回の科目など）は，テスト用の小さなデータベースと設定ファイルで確かめる
describe('テスト用データベースでの時間割の作成と確認', () => {
  const key = (科目コード, クラス = null) => ({ 科目コード, クラス })
  const { label_thresholds } = loadData(INTELLIGENT).設定ファイル
  const category = (id, level, min_credits, rest = {}) => ({
    id,
    match: { [`科目区分${level}`]: id },
    min_credits,
    ...rest,
  })
  const config = {
    annual_credit_cap: 48,
    term_credit_cap: 30,
    term_credit_min: 2,
    label_thresholds,
    requirements: {
      id: '合計',
      min_credits: 12,
      children: [
        category('選択', 1, 8, {
          children: [
            category('A', 2, 4, {
              children: [category('1a', 3, 2, { must_register: true }), category('2', 3, null)],
            }),
            category('B', 2, 2, { max_credits: 2 }),
          ],
        }),
      ],
    },
  }
  const labels = {
    おすすめ: { 登録者数: 50, 得点分布: { A: 60, F: 0 } },
    高難易度: { 登録者数: 50, 得点分布: { A: 10, F: 40 } },
  }
  const course = (科目コード, 科目区分2, 科目区分3, slots, values = {}) => ({
    ...key(科目コード),
    科目名: `科目${科目コード}`,
    配当年次: 2,
    単位: 2,
    科目区分1: '選択',
    科目区分2,
    科目区分3,
    科目区分4: null,
    開講期間: '春',
    開講コマ: slots,
    登録者数: null,
    得点分布: null,
    ...values,
  })
  const record = (科目コード, 学期 = '春', 修得状況 = '履修中', 学年 = 2) => ({
    ...key(科目コード),
    学年,
    学期,
    修得状況,
  })
  const plan = (database, records = [], ...rest) =>
    planTimetable(database, config, '学部', true, records, [], 2, '4月', ...rest)
  const codes = (list) => list.map(({ 科目コード }) => 科目コード)

  test('追加候補の理由：登録必須，不足が残る一番下の区分，空きコマ', () => {
    const database = [
      course(101, 'A', '1a', [['月', [1]]]),
      course(102, 'A', '2', [['火', [1]]]),
      course(103, 'B', null, [['水', [1]]]),
      course(104, 'B', null, [['木', [1]]]),
    ]
    const records = [record(104, '春', '修得', 1)]
    const { 不足単位表 } = getShortage(database, config, records, [])
    const freeSlots = ['月', '火', '水'].map((開講曜日) => ({ 開講曜日, 開講講時: 1 }))
    expect(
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
    ).toEqual([
      { ...key(101), 理由: '登録必須' },
      // 区分2に必要単位数はないため，その上のAの不足とする
      { ...key(102), 理由: '選択・Aの不足を補う' },
      // Bは上限まで修得しているため，加えても不足は減らない
      { ...key(103), 理由: '空きコマに入る' },
    ])
  })

  test('不足が合計だけに残る場合の理由', () => {
    const database = [course(101, 'A', '2', [['月', [1]]])]
    const totalOnly = {
      ...config,
      requirements: { id: '合計', min_credits: 4, children: [{ id: '選択', match: {} }] },
    }
    for (const [program, hasYear, 理由] of [
      ['学部', true, '卒業に必要な単位を補う'],
      ['大学院', false, '修了に必要な単位を補う'],
    ]) {
      expect(
        planTimetable(database, totalOnly, program, hasYear, [], [], 2, '4月').追加候補の一覧,
      ).toEqual([{ ...key(101), 理由 }])
    }
  })

  test('週2回の科目は，両方のコマが空いている場合だけ追加候補にする', () => {
    const twice = course(201, 'A', '2', [
      ['月', [1]],
      ['木', [2]],
    ])
    const other = course(202, 'A', '2', [['木', [2]]])
    expect(codes(plan([twice]).追加候補の一覧)).toEqual([201])
    expect(codes(plan([twice, other], [record(202)]).追加候補の一覧)).toEqual([])
    // どちらかの曜日を空ける場合も追加しない
    expect(codes(plan([twice], [], '木').追加候補の一覧)).toEqual([])
    expect(codes(plan([twice], [record(201)], '木').外す科目の一覧)).toEqual([201])
  })

  test('同じコマには1科目だけ入れ，おすすめの科目を先にする', () => {
    const database = [
      course(301, 'A', '2', [['月', [1]]]),
      course(302, 'A', '2', [['月', [1]]], labels.おすすめ),
      course(303, 'A', '2', [['火', [1]]], { 配当年次: 3 }),
    ]
    expect(codes(plan(database).追加候補の一覧)).toEqual([302])
  })

  test('空ける学期を指定すると，その学期の科目だけを入れ替える', () => {
    const both = (code, day) => [
      course(code, 'A', '2', [[day, [1]]]),
      course(code + 1, 'A', '2', [[day, [1]]], { 開講期間: '秋' }),
    ]
    const database = [...both(301, '金'), ...both(303, '火'), ...both(305, '金')]
    const records = [record(301), record(302, '秋')]
    const result = (...args) => {
      const { 外す科目の一覧, 追加候補の一覧 } = plan(database, records, ...args)
      return [codes(外す科目の一覧), codes(追加候補の一覧)]
    }
    expect(result('金', '春')).toEqual([[301], [303]])
    expect(result('金', '秋')).toEqual([[302], [304]])
    expect(result('金')).toEqual([
      [301, 302],
      [303, 304],
    ])
  })

  test('代替候補の条件と理由', () => {
    const database = [
      course(201, 'A', '2', [['月', [1]]], labels.高難易度),
      course(202, 'A', '2', [['月', [1]]], labels.おすすめ),
      course(203, 'A', '2', [['火', [1]]], labels.おすすめ),
      course(204, 'A', '2', [['月', [1]]], { ...labels.おすすめ, 開講期間: '秋' }),
      // 区分が違う，おすすめでない，配当年次が上の科目は含めない
      course(205, 'A', '1a', [['水', [1]]], labels.おすすめ),
      course(206, 'A', '2', [['木', [1]]]),
      course(207, 'A', '2', [['金', [1]]], { ...labels.おすすめ, 配当年次: 3 }),
    ]
    expect(
      checkTimetable(database, config, '学部', true, [record(201)], [], 2, '4月').代替案,
    ).toEqual([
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
})
