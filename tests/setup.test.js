// 初回設定，過去に修得した科目の登録，必修の自動登録（機能1）
import { describe, expect, test } from 'vitest'
import { GRADUATE, INTELLIGENT, openApp, startApp, SYSTEM_DESIGN } from './helpers.js'

const RETRY =
  '1行目に現在より前の学年（例：1年）または学年・学期（例：1年春学期）を書いて送り直してください．'
const texts = (replies) => replies.map(({ 文 }) => 文)

describe('初回設定', () => {
  test('保存データがなければ設定画面を表示し，すべて選ぶまで始められない', async () => {
    const page = await openApp()
    expect(page.dialog().text()).toContain('はじめに')
    expect(page.wrapper.find('.chat-panel textarea').element.disabled).toBe(true)

    const start = () => page.button('はじめる ▶').element.disabled
    expect(start()).toBe(true)
    await page.chooseSetup({ program: INTELLIGENT })
    expect(start()).toBe(true)
    await page.chooseSetup({ year: 2 })
    expect(start()).toBe(true)
    await page.chooseSetup({ month: '4月' })
    expect(start()).toBe(false)
  })

  test('学年は学部が1〜4年，大学院が1〜2年で，選べなくなった学年は選び直しになる', async () => {
    const page = await openApp()
    const years = () =>
      page
        .dialog()
        .findAll('input[name="setup-dialog-grade"]')
        .map((input) => input.element.value)
    await page.chooseSetup({ program: SYSTEM_DESIGN, year: 3, month: '9月' })
    expect(years()).toEqual(['1', '2', '3', '4'])
    await page.chooseSetup({ program: GRADUATE })
    expect(years()).toEqual(['1', '2'])
    expect(page.button('はじめる ▶').element.disabled).toBe(true)
  })

  test.each([
    [INTELLIGENT, 2, '4月', '春'],
    [SYSTEM_DESIGN, 3, '9月', '秋'],
    [GRADUATE, 1, '4月', '春'],
  ])('%s %i年%sで始めると，ヘッダーと尋ねる文に反映する', async (program, year, month, term) => {
    const page = await startApp(program, year, month, { finish: false })
    expect(page.dialog().exists()).toBe(false)
    expect(page.meta()).toEqual([program, `${year}年 ${month} 時点`])
    expect(texts(page.replies())).toEqual([
      `${program}に所属の${year}年${term}学期ですね．` +
        '過去に修得した科目を，学年ごと（または学年・学期ごと）に教えてください．' +
        '1行目に学年（例：1年）または学年・学期（例：1年春学期），2行目以降に科目名を1行に1つずつ書いてください．' +
        'すべて送り終えたら「以上」と送ってください．',
    ])
  })
})

describe('過去に修得した科目の登録', () => {
  test('学年・学期を書くと，その学期の修得済み科目になる', async () => {
    const page = await startApp(INTELLIGENT, 2, '4月', { finish: false })
    expect(page.shortage()).toBe(128)
    const replies = await page.send('1年春学期\n情報工学概論Ⅰ\n解析学Ⅰ')
    expect(texts(replies)).toEqual([
      '1年春学期の科目を2件登録しました．続けて次の学期を送るか，すべて送り終えたら「以上」と送ってください．',
    ])
    // 1単位と2単位
    expect(page.shortage()).toBe(125)
    expect(page.store.records).toEqual([
      { 学年: 1, 学期: '春', 科目コード: 11610003, クラス: null, 修得状況: '修得' },
      { 学年: 1, 学期: '春', 科目コード: 11610070, クラス: null, 修得状況: '修得' },
    ])

    // 登録済みの科目だけを送っても増えず，登録済みと伝える
    expect(texts(await page.send('1年春学期\n情報工学概論Ⅰ\n解析学Ⅰ'))).toEqual([
      '情報工学概論Ⅰはすでに登録されています．\n解析学Ⅰはすでに登録されています．',
    ])
    expect(page.shortage()).toBe(125)

    // 登録できた科目がある場合は，件数に続けて伝える（同じ科目を2回書いても1回だけ伝える）
    expect(texts(await page.send('1年春学期\n線形代数学Ⅰ\n解析学Ⅰ\n解析学Ⅰ'))).toEqual([
      '1年春学期の科目を1件登録しました．続けて次の学期を送るか，すべて送り終えたら「以上」と送ってください．',
      '解析学Ⅰはすでに登録されています．',
    ])
  })

  test('学年だけを書くと，科目の開講期間の学期に登録する', async () => {
    const page = await startApp(INTELLIGENT, 2, '4月', { finish: false })
    const names = ['情報工学概論Ⅰ', '情報工学概論Ⅱ', '解析学Ⅰ', '線形代数学Ⅰ']
    expect(texts(await page.send(['1年', ...names].join('\n')))).toEqual([
      '1年の科目を4件登録しました（春学期3件，秋学期1件）．続けて次の学年を送るか，すべて送り終えたら「以上」と送ってください．',
    ])
    expect(page.store.records.map(({ 学期 }) => 学期)).toEqual(['春', '秋', '春', '春'])
  })

  test('学年だけを書いたとき，まだ終わっていない学期の科目は登録しない', async () => {
    const page = await startApp(INTELLIGENT, 2, '9月', { finish: false })
    expect(texts(await page.send('2年\n画像処理\n情報理論'))).toEqual([
      '2年の科目を1件登録しました（春学期1件）．続けて次の学年を送るか，すべて送り終えたら「以上」と送ってください．',
      '情報理論は2年秋学期の科目のため，まだ登録できません．',
    ])
    expect(texts(await page.send('2年\n情報理論'))).toEqual([
      '情報理論は2年秋学期の科目のため，まだ登録できません．',
    ])
  })

  test.each([
    [1, '4月', '1年'],
    [2, '4月', '2年'],
    [2, '4月', '2年春学期'],
    [2, '4月', '3年'],
    [2, '9月', '2年秋学期'],
    [2, '4月', '1年生'],
    [2, '4月', '1年夏学期'],
    [2, '4月', '情報工学概論Ⅱ'],
  ])('%i年%sに1行目が「%s」なら，送り直しを求める', async (year, month, heading) => {
    const page = await startApp(INTELLIGENT, year, month, { finish: false })
    expect(texts(await page.send(`${heading}\n情報工学概論Ⅰ`))).toEqual([RETRY])
    expect(page.store.records).toEqual([])
  })

  test('クラスがある科目は候補を示し，クラスを書いて送り直すと登録する', async () => {
    const page = await startApp(INTELLIGENT, 2, '4月', { finish: false })
    const [reply] = await page.send('1年\n建学の精神とキリスト教')
    expect(reply.文).toContain('「建学の精神とキリスト教」の候補から科目名とクラスを選んで')
    expect(reply.文).toContain('建学の精神とキリスト教 クラス508')
    expect(reply.文).toMatch(/\n例）1年\n建学の精神とキリスト教 クラス501$/u)
    expect(texts(await page.send('1年\n建学の精神とキリスト教 クラス505'))).toEqual([
      '1年の科目を1件登録しました（秋学期1件）．続けて次の学年を送るか，すべて送り終えたら「以上」と送ってください．',
    ])
    expect(page.store.records).toEqual([
      { 学年: 1, 学期: '秋', 科目コード: 16001000, クラス: 505, 修得状況: '修得' },
    ])
  })

  test('同じ科目は，クラスが違っても1つまで登録する', async () => {
    const page = await startApp(INTELLIGENT, 2, '4月', { finish: false })
    const name = '建学の精神とキリスト教'
    expect(texts(await page.send(`1年\n${name} クラス501\n${name} クラス505`))).toEqual([
      '1年の科目を1件登録しました（春学期1件）．続けて次の学年を送るか，すべて送り終えたら「以上」と送ってください．',
      `${name}（クラス501）はすでに登録されています．`,
    ])
    // 送ったクラスではなく，登録されているクラスを伝える
    expect(texts(await page.send(`1年\n${name} クラス505`))).toEqual([
      `${name}（クラス501）はすでに登録されています．`,
    ])
    expect(page.store.records.map(({ クラス }) => クラス)).toEqual([501])
  })

  test('データベースにない科目は，表示された入力欄から登録する', async () => {
    const page = await startApp(INTELLIGENT, 2, '4月', { finish: false })
    const [{ 文, 入力欄 }] = await page.send('1年春学期\n英語セミナー１')
    expect(文).toBe(
      '「英語セミナー１」がデータベースに見つかりませんでした．' +
        '科目名を間違えた場合は，この入力欄は使わずに，学年（または学年・学期）と正しい科目名をもう一度送ってください．' +
        '\n例）1年春学期\n正しい科目名',
    )
    expect(入力欄.text()).toContain('1年春学期の修得済み科目')
    expect(入力欄.text()).toContain('英語セミナー１')
    // 科目名と学期は決まっているので，単位と科目区分だけを入力する
    expect(入力欄.findAll('.px-label').map((label) => label.text())).toEqual([
      '単位',
      '科目区分1',
      '科目区分2',
      '科目区分3',
      '科目区分4',
    ])
    expect(page.button('登録', 入力欄).element.disabled).toBe(true)
    await page.fillManualForm(入力欄, {
      単位: 2,
      科目区分1: '選択',
      科目区分2: 'B',
      科目区分3: 'Ⅰ',
    })
    await 入力欄.trigger('submit')
    expect(page.wrapper.find('.manual-form').text()).toBe('「英語セミナー１」を登録しました．')
    expect(page.shortage()).toBe(126)

    // 同じ学期の同じ科目名は，もう入力欄を出さず，登録済みと伝える
    for (const heading of ['1年春学期', '1年']) {
      const [again, ...others] = await page.send(`${heading}\n英語セミナー１`)
      expect(again).toMatchObject({
        文: '英語セミナー１はすでに登録されています．',
        入力欄: null,
      })
      expect(others).toEqual([])
    }
    const reply = await (await page.send('以上'), page.ask('あと何単位？'))
    expect(reply.表[0].区分['選択・B・Ⅰ']).toBe('2/8')
  })

  test('学年だけを書いたときの入力欄では，現在より前の学期から選ぶ', async () => {
    for (const [heading, year, month, terms] of [
      ['1年', 2, '4月', ['春学期', '秋学期']],
      ['2年', 2, '9月', ['春学期']],
    ]) {
      const page = await startApp(INTELLIGENT, year, month, { finish: false })
      const [{ 入力欄 }] = await page.send(`${heading}\n英語セミナー１`)
      const options = 入力欄.findAll('label')[0].findAll('option:not([disabled])')
      expect(options.map((option) => option.text())).toEqual(terms)
      await page.fillManualForm(入力欄, { 単位: 1, 科目区分1: '選択' })
      expect(page.button('登録', 入力欄).element.disabled).toBe(true)
      await page.fillManualForm(入力欄, { 学期: '春' })
      await 入力欄.trigger('submit')
      expect(page.store.manualCourses).toMatchObject([{ 科目名: '英語セミナー１', 学期: '春' }])
    }
  })

  test('情報工学専攻の入力欄には，科目区分3・4がない', async () => {
    const page = await startApp(GRADUATE, 2, '4月', { finish: false })
    const [{ 入力欄 }] = await page.send('1年春学期\n他専攻の科目')
    expect(入力欄.findAll('.px-label').map((label) => label.text())).toEqual([
      '単位',
      '科目区分1',
      '科目区分2',
    ])
  })
})

// DBの配当年次・科目区分・開講期間から手で求めた，自動で登録される科目
const INTELLIGENT_REQUIRED = {
  1: {
    春: [
      '情報工学概論Ⅰ',
      '解析学Ⅰ',
      '線形代数学Ⅰ',
      'ＣプログラミングⅠ',
      'コンピュータネットワーク',
    ],
    秋: [
      '情報工学概論Ⅱ',
      '情報数学Ⅰ',
      'ＣプログラミングⅡ',
      'コンピュータグラフィックス',
      'コンピュータ基礎実習',
    ],
  },
  2: {
    春: ['数理統計学', 'ＪａｖａプログラミングⅠ', '通信ネットワーク', 'データベースシステム'],
    秋: [
      '情報工学実験Ⅰ',
      'ＪａｖａプログラミングⅡ',
      'オペレーティングシステム',
      '言語理論',
      '計算機ハードウェア',
    ],
  },
  3: { 春: ['情報工学実験Ⅱ'], 秋: ['情報工学応用論'] },
  4: { 春: [], 秋: [] },
}
const SYSTEM_DESIGN_REQUIRED = {
  1: {
    春: ['計算機構成論', 'プログラミングＪａｖａⅠ', '人間と情報システムⅠ'],
    秋: ['論理回路', 'プログラミングＪａｖａⅡ', '人間と情報システムⅡ'],
  },
  2: {
    春: ['情報ネットワーク', 'アルゴリズムとデータ構造入門', '情報システム演習実験Ⅰ', 'データ工学'],
    秋: ['プログラミングＣ言語Ⅰ', '情報システム演習実験Ⅱ', 'マルチメディア信号処理', '機械学習'],
  },
  3: {
    春: [
      '情報システム演習実験Ⅲ',
      'ソフトウェア工学',
      '画像工学',
      'オペレーティングシステム',
      '社会情報システム',
    ],
    秋: ['情報システム応用', '技術英語'],
  },
  4: { 春: [], 秋: [] },
}

describe('「以上」と送ったときの必修の自動登録', () => {
  const cases = [
    [INTELLIGENT, INTELLIGENT_REQUIRED],
    [SYSTEM_DESIGN, SYSTEM_DESIGN_REQUIRED],
  ].flatMap(([program, required]) =>
    Object.entries(required).flatMap(([year, terms]) =>
      ['4月', '9月'].map((month) => [program, Number(year), month, terms]),
    ),
  )
  test.each(cases)('%s %i年%s', async (program, year, month, terms) => {
    const page = await startApp(program, year, month, { finish: false })
    const [{ 文 }] = await page.send('以上')
    const spring = month === '4月' ? terms.春 : []
    const count = spring.length + terms.秋.length
    expect(文.split('\n')[0]).toBe(
      `入力ありがとうございます．${year}年の必修科目を${count}件，時間割に登録しました．`,
    )
    if (month === '4月') {
      expect(new Set(page.courseNames())).toEqual(new Set(spring))
      await page.tab('秋').trigger('click')
    }
    expect(new Set(page.courseNames())).toEqual(new Set(terms.秋))

    const thesis = month === '4月' ? '卒業論文Ⅰ，卒業論文Ⅱ' : '卒業論文Ⅱ'
    if (year === 4) {
      expect(文).toContain(
        `\n${thesis}は，「集中・インターネット」欄から自分のクラスを登録してください．`,
      )
    } else {
      expect(文).not.toContain('自分のクラスを登録')
    }
    expect(文).not.toContain('配当年次に注意')
  })

  test.each([
    ['4月', ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ']],
    ['9月', ['Ⅱ', 'Ⅳ']],
  ])('情報工学専攻の%sは，研究実験を自分で登録するよう案内する', async (month, numbers) => {
    for (const year of [1, 2]) {
      const page = await startApp(GRADUATE, year, month, { finish: false })
      const [{ 文 }] = await page.send('以上')
      const [first, guide] = 文.split('\n')
      expect(first).toBe(
        `入力ありがとうございます．${year}年の必修科目を0件，時間割に登録しました．`,
      )
      const [names, rest] = guide.split('は，')
      expect(names.split('，').sort()).toEqual(numbers.map((n) => `情報工学研究実験${n}`))
      expect(rest).toBe(
        '「集中・インターネット」欄から自分のクラスを登録してください．配当年次に注意して，今の学年の科目だけを登録してください．',
      )
    }
  })

  test('修得済みの必修は登録しない', async () => {
    const page = await startApp(INTELLIGENT, 2, '4月', { past: ['1年春学期\n数理統計学'] })
    expect(page.courseNames()).not.toContain('数理統計学')
    expect(page.courseNames()).toContain('データベースシステム')
  })

  test.each([
    [INTELLIGENT, 'ＣプログラミングⅠ', 'プログラミング', '卒業'],
    [SYSTEM_DESIGN, 'プログラミングＪａｖａⅠ', 'プログラミング', '卒業'],
    [GRADUATE, '計算機アーキテクチャ特論', 'ネットワーク', '修了'],
  ])('%sの質問の例を最後に示す', async (program, course, topic, goal) => {
    const page = await startApp(program, 1, '4月', { finish: false })
    const [{ 文 }] = await page.send('以上')
    expect(文.split('\n\n').at(-1)).toBe(
      [
        'このチャットでは履修について，以下のような質問ができます．',
        `・${course}の概要を教えて`,
        `・${course}の得点分布は？`,
        `・${topic}を学べる授業は？`,
        '・今年の時間割を組んで',
        '・金曜を空けて',
        '・この時間割で大丈夫？',
        `・${goal}まであと何単位？`,
      ].join('\n'),
    )
  })
})
