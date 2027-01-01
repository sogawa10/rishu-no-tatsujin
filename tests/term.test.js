// 次の学期への移動と，保存データの復元（機能1，仕様書6章 store）
import { describe, expect, test } from 'vitest'
import { GRADUATE, INTELLIGENT, openApp, startApp, STORAGE_KEY, SYSTEM_DESIGN } from './helpers.js'

const lastText = (page) => page.replies().at(-1).文
const readStorage = () => JSON.parse(localStorage.getItem(STORAGE_KEY))
const writeStorage = (state) => localStorage.setItem(STORAGE_KEY, JSON.stringify(state))

describe('次の学期へ', () => {
  test('今の学期の科目だけを示し，すべて選ぶまで進めない', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    await page.addManual('土', 1, { 科目名: '科目Ａ', 単位: 2, 科目区分1: '選択' })
    await page.button('次の学期へ').trigger('click')
    const dialog = page.dialog()
    expect(dialog.find('h2').text()).toBe('1年春学期の修得状況')
    expect(dialog.text()).toContain('1年 9月')
    const names = dialog
      .findAll('.next-term-info > div:nth-child(2)')
      .map((name) => name.text())
      .sort()
    // 2コマ続きの科目も1行にまとめる
    expect(names).toEqual(
      [
        '情報工学概論Ⅰ',
        '解析学Ⅰ',
        '線形代数学Ⅰ',
        'ＣプログラミングⅠ',
        'コンピュータネットワーク',
        '科目Ａ',
      ].sort(),
    )
    const submit = page.button('次の学期へ ▶').element
    expect(submit.disabled).toBe(true)
    const passes = dialog.findAll('input[value="修得"]')
    for (const input of passes.slice(1)) await input.setValue()
    expect(submit.disabled).toBe(true)
    await passes[0].setValue()
    expect(submit.disabled).toBe(false)

    await page.button('キャンセル').trigger('click')
    expect(page.meta()[1]).toBe('1年 4月 時点')
    expect(page.store.records.every(({ 修得状況 }) => 修得状況 === '履修中')).toBe(true)
  })

  test('修得・落単を記録し，前の学期は変更できなくなる', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    await page.addManual('土', 1, { 科目名: '科目Ａ', 単位: 2, 科目区分1: '選択' })
    await page.advance(['解析学Ⅰ', '科目Ａ'])
    expect(page.meta()[1]).toBe('1年 9月 時点')
    expect(page.tab('春').element.disabled).toBe(true)
    expect(page.courseNames()).toContain('情報数学Ⅰ')
    const status = Object.fromEntries(
      page.store.records.map(({ 科目コード, 修得状況 }) => [科目コード, 修得状況]),
    )
    expect([status[11610070], status[11610071], status[11610072]]).toEqual([
      '落単',
      '修得',
      '履修中',
    ])
    expect(page.store.manualCourses).toMatchObject([{ 科目名: '科目Ａ', 修得状況: '落単' }])

    const saved = JSON.stringify(page.store.manualCourses)
    page.store.removeCourse('春', '科目Ａ')
    page.store.removeCourse('春', { 科目コード: 11610071, クラス: null })
    expect(JSON.stringify(page.store.manualCourses)).toBe(saved)
    expect(page.store.records).toHaveLength(10)
  })

  test('次の学年の4月に進むと，その学年の必修を登録して知らせる', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    const count = page.messageCount()
    await page.advance()
    expect(page.messageCount()).toBe(count)
    await page.advance()
    expect(page.meta()[1]).toBe('2年 4月 時点')
    expect(lastText(page)).toBe('2年の必修科目を9件，時間割に登録しました．')
    expect(page.tab('春').attributes('aria-pressed')).toBe('true')
    // 前の学年の時間割は表示しない
    expect(page.courseNames().sort()).toEqual(
      ['数理統計学', 'ＪａｖａプログラミングⅠ', '通信ネットワーク', 'データベースシステム'].sort(),
    )
    // 1年の17単位と2年の18単位
    expect(page.shortage()).toBe(93)
  })

  test('研究室ごとにクラスが分かれた科目は，進んだときも案内する', async () => {
    const page = await startApp(SYSTEM_DESIGN, 3, '9月')
    await page.advance()
    expect(lastText(page)).toBe(
      '4年の必修科目を0件，時間割に登録しました．\n' +
        '卒業論文Ⅰ，卒業論文Ⅱは，「集中・インターネット」欄から自分のクラスを登録してください．',
    )
  })

  test.each([
    [INTELLIGENT, 4],
    [SYSTEM_DESIGN, 4],
    [GRADUATE, 2],
  ])('%sは，最終学年（%i年）の9月より先に進めない', async (program, year) => {
    const page = await startApp(program, year, '4月')
    expect(page.button('次の学期へ').element.disabled).toBe(false)
    await page.advance()
    expect(page.meta()[1]).toBe(`${year}年 9月 時点`)
    expect(page.button('次の学期へ').element.disabled).toBe(true)
  })

  test('科目がない学期も進める', async () => {
    const page = await startApp(GRADUATE, 1, '4月')
    await page.button('次の学期へ').trigger('click')
    expect(page.dialog().text()).toContain('この学期に登録した科目はありません．')
    await page.dialog().trigger('submit')
    expect(page.meta()[1]).toBe('1年 9月 時点')
  })
})

describe('保存データの復元', () => {
  const snapshot = (page) => [
    page.meta(),
    page.shortageText(),
    page.credits(),
    page.cells(),
    page.wrapper.find('.chat-panel-log').html(),
  ]

  test('再読み込みしても，時間割・チャット・案の登録が続けられる', async () => {
    const page = await startApp(INTELLIGENT, 2, '4月', {
      past: ['1年\nＣプログラミングⅠ\n英語セミナー１'],
    })
    await page.add('木', 2, '画像処理')
    await page.ask('あと何単位？')
    await page.ask('Cプログラミング1の得点分布は？')
    const plan = await page.ask('今年の時間割を組んで')
    const count = plan.表[0].行.length
    const before = snapshot(page)

    const restored = await openApp()
    expect(restored.dialog().exists()).toBe(false)
    expect(snapshot(restored)).toEqual(before)
    expect((await restored.ask('この案で登録して')).文).toBe(`${count}件を時間割に登録しました．`)
  })

  test('過去の科目を入力している途中でも続けられる', async () => {
    const page = await startApp(INTELLIGENT, 2, '4月', {
      past: ['1年\n英語セミナー１'],
      finish: false,
    })
    expect(page.meta()[1]).toBe('2年 4月 時点')
    const restored = await openApp()
    const form = restored.wrapper.find('.manual-form')
    await restored.fillManualForm(form, { 学期: '秋', 単位: 2, 科目区分1: '選択' })
    await form.trigger('submit')
    expect(restored.shortage()).toBe(126)
    const [reply] = await restored.send('以上')
    expect(reply.文).toContain('2年の必修科目を9件')
  })

  test('学期を進めたあとの状態も保存する', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    await page.advance(['解析学Ⅰ'])
    const before = snapshot(page)
    expect(snapshot(await openApp())).toEqual(before)
  })

  test('保存するのは，メタ情報・履修状況・データベースにない科目・チャットの履歴だけ', async () => {
    await startApp(INTELLIGENT, 1, '4月')
    expect(Object.keys(readStorage()).sort()).toEqual(
      ['meta', 'records', 'manualCourses', 'messages'].sort(),
    )
    expect(readStorage().meta).toEqual({
      所属: INTELLIGENT,
      現在の学年: 1,
      現在の時期: '4月',
      修得済み科目の入力状況: '完了',
    })
  })

  test('入力中でチャットの履歴がない保存データには，尋ねる文を表示する', async () => {
    await startApp(INTELLIGENT, 2, '4月', { finish: false })
    const { messages, ...saved } = readStorage()
    writeStorage(saved)
    const page = await openApp()
    expect(page.replies().map(({ 文 }) => 文)).toEqual([messages[0].内容.文])
  })

  test.each([
    ['JSONでない', () => '{'],
    ['空', () => 'null'],
    ['存在しない所属', (state) => ({ ...state, meta: { ...state.meta, 所属: '機械工学科' } })],
    ['存在しない学年', (state) => ({ ...state, meta: { ...state.meta, 現在の学年: 5 } })],
    ['履修状況がない', (state) => ({ ...state, records: undefined })],
    ['項目が欠けた科目', (state) => ({ ...state, manualCourses: [{ 科目名: '科目Ａ' }] })],
  ])('壊れた保存データ（%s）では，初回設定からやり直せる', async (_, change) => {
    await startApp(INTELLIGENT, 1, '4月')
    const changed = change(readStorage())
    localStorage.setItem(
      STORAGE_KEY,
      typeof changed === 'string' ? changed : JSON.stringify(changed),
    )
    const page = await openApp()
    expect(page.dialog().text()).toContain('はじめに')
    await page.setup(GRADUATE, 1, '4月')
    expect(page.meta()).toEqual([GRADUATE, '1年 4月 時点'])
  })

  test('以前の形で保存した回答も表示し，学年・時期がない案は登録させない', async () => {
    await startApp(INTELLIGENT, 1, '4月')
    const state = readStorage()
    state.messages.push({
      送信者: 'システム',
      内容: {
        文: '以前の時間割案です．',
        表: [
          {
            表題: '不足単位表',
            列: ['区分', '必要単位', '修得単位（見込み）', '不足単位'],
            行: [['1a', 2, 0, 2]],
            行の書式: [{ 深さ: 3, 強調: true, ラベル: null }],
          },
        ],
        入力欄: null,
        時間割案: {
          追加する科目の一覧: [{ 科目コード: 11610220, クラス: null, 学期: '春' }],
          外す科目の一覧: [],
        },
      },
    })
    writeStorage(state)
    const page = await openApp()
    expect(page.replies().at(-1)).toMatchObject({
      文: '以前の時間割案です．',
      表: [{ 表題: '不足単位表', 行: [['1a', '2', '0', '2']] }],
      登録ボタン: null,
    })
    expect(page.wrapper.find('tr.px-row--warn').exists()).toBe(true)
    expect((await page.ask('登録して')).文).toContain('登録できる時間割案がありません')
  })
})
