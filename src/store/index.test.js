import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { createPinia } from 'pinia'
import { createServer } from 'vite'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'

const affiliation = 'インテリジェント情報工学科'
const course = { 科目コード: 11610003, クラス: null } // 情報工学概論Ⅰ
const storageKey = 'rishu-no-tatsujin'
const saved = new Map()
let vite
let useStore
let requiredCourses
let chatAnswers

// 担当モジュールの新しい入出力を使い、store と既存ロジックの接続を検証する。
const dependencyFixtures = {
  name: 'store-dependency-fixtures',
  enforce: 'pre',
  resolveId(id, importer) {
    if (id.startsWith('virtual:store-')) return '\0' + id
    if (!importer?.replaceAll('\\', '/').split('?')[0].endsWith('/src/store/index.js')) return
    if (id.endsWith('/logic/planner.js')) return '\0virtual:store-planner'
    if (id.endsWith('/logic/chat.js')) return '\0virtual:store-chat'
  },
  load(id) {
    if (id === '\0virtual:store-planner') {
      return `
        export const requiredCourses = { result: null, calls: [] }
        export function getRequiredCourses(...args) {
          requiredCourses.calls.push(args)
          return requiredCourses.result ?? {
            登録する科目の一覧: [],
            自分で登録が必要な必修の科目名の一覧: [],
          }
        }
      `
    }
    if (id === '\0virtual:store-chat') {
      return `
        import { answerChat as realAnswer } from '/src/logic/chat.js'
        export {
          getCourseListCandidates,
          getQuestionExamples,
          parseCourseList,
        } from '/src/logic/chat.js'
        export const chatAnswers = new Map()
        export function answerChat(...args) {
          return chatAnswers.get(args[4]) ?? realAnswer(...args)
        }
      `
    }
  },
}

before(async () => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => saved.set(key, value),
    },
  })
  vite = await createServer({
    appType: 'custom',
    plugins: [dependencyFixtures],
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  const storeModule = await vite.ssrLoadModule('/src/store/index.js')
  useStore = storeModule.useStore
  const plannerFixture = await vite.ssrLoadModule('virtual:store-planner')
  requiredCourses = plannerFixture.requiredCourses
  const chatFixture = await vite.ssrLoadModule('virtual:store-chat')
  chatAnswers = chatFixture.chatAnswers
})

beforeEach(() => {
  saved.clear()
  requiredCourses.result = null
  requiredCourses.calls.length = 0
  chatAnswers.clear()
})
after(async () => {
  await vite?.close()
})

function start(pinia = createPinia()) {
  const store = useStore(pinia)
  store.initState(affiliation, 2, '4月')
  return store
}

function manualCourse(overrides = {}) {
  return {
    科目名: '手入力科目',
    単位: 2,
    科目区分1: '選択',
    学年: 2,
    学期: '春',
    開講曜日: ['月'],
    開講講時: [1],
    修得状況: '履修中',
    ...overrides,
  }
}

test('過去の修得科目を登録し、未登録の科目とクラス候補をチャットに表示する', async () => {
  const pinia = createPinia()
  const store = start(pinia)
  store.sendMessage('2年春学期\n情報工学概論Ⅰ')
  assert.equal(store.records.length, 0)

  store.sendMessage('1年春学期\n情報工学概論Ⅰ\n未登録演習\n卒業論文Ｉ')
  const [confirmation, unknownCourse, classCandidates] = store.messages.slice(-3)
  assert.match(confirmation.内容.文, /1年春学期の科目を1件登録しました/u)
  assert.deepEqual(unknownCourse.内容.入力欄, { 学年: 1, 学期: '春', 科目名: '未登録演習' })
  assert.match(classCandidates.内容.文, /クラス14/u)
  assert.equal(
    unknownCourse.内容.文,
    '「未登録演習」がデータベースに見つかりませんでした．科目名を間違えた場合は，この入力欄は使わずに，学年（または学年・学期）と正しい科目名をもう一度送ってください．\n例）1年春学期\n正しい科目名',
  )
  assert.match(classCandidates.内容.文, /\n例）1年春学期\n卒業論文/u)

  store.sendMessage('1年春学期\n情報工学概論Ⅰ')
  assert.deepEqual(store.records, [{ 学年: 1, 学期: '春', ...course, 修得状況: '修得' }])
  assert.equal(store.addCourse('春', course), '修得済み')

  const { default: ChatPanel } = await vite.ssrLoadModule('/src/components/ChatPanel.vue')
  const app = createSSRApp(ChatPanel).use(pinia)
  const html = await renderToString(app)
  assert.match(html, /過去に修得した科目を/u)
  assert.match(html, /1年春学期の科目を1件登録しました/u)
  assert.match(html, /未登録演習/u)
  assert.match(html, /クラス14/u)

  const unknown = manualCourse({
    科目名: '未登録演習',
    学年: 1,
    開講曜日: null,
    開講講時: null,
    修得状況: '修得',
  })
  assert.equal(store.addManualCourse(unknown), 'できる')
  assert.equal(store.addManualCourse(unknown), '登録済み')
  assert.equal(store.manualCourses[0].修得状況, '修得')
})

test('過去の科目をすべて特定できた場合も、実際に追加した件数だけ通知する', () => {
  const store = start()
  store.sendMessage('1年春学期\n情報工学概論Ⅰ\n解析学Ⅰ\n情報工学概論Ⅰ')

  assert.equal(store.records.length, 2)
  assert.deepEqual(store.messages.at(-1), {
    送信者: 'システム',
    内容: {
      文: '1年春学期の科目を2件登録しました．続けて次の学期を送るか，すべて送り終えたら「以上」と送ってください．',
      表: [],
      入力欄: null,
      時間割案: null,
    },
  })

  const messageCount = store.messages.length
  store.sendMessage('1年春学期\n情報工学概論Ⅰ\n解析学Ⅰ')
  assert.equal(store.records.length, 2)
  assert.deepEqual(
    store.messages.slice(messageCount).map((message) => message.送信者),
    ['ユーザー'],
  )
})

const systemTexts = (store, from) =>
  store.messages
    .slice(from)
    .filter(({ 送信者 }) => 送信者 === 'システム')
    .map(({ 内容 }) => 内容.文)

test('1行目が学年だけの場合は、科目の開講期間の学期に登録し、学期ごとの件数を伝える', async () => {
  const pinia = createPinia()
  const store = start(pinia)
  assert.match(store.messages[0].内容.文, /1行目に学年（例：1年）または学年・学期/u)
  store.sendMessage(
    [
      '1年',
      '情報工学概論Ⅰ',
      '情報工学概論Ⅱ',
      '解析学Ⅰ',
      '線形代数学Ⅰ',
      'Academic English for Science 2',
      '建学の精神とキリスト教',
    ].join('\n'),
  )

  const nameOf = (row) =>
    store.courseData.データベース.find(({ 科目コード }) => 科目コード === row.科目コード).科目名
  assert.deepEqual(
    store.records.map((row) => [nameOf(row), row.学年, row.学期, row.修得状況]),
    [
      ['情報工学概論Ⅰ', 1, '春', '修得'],
      ['情報工学概論Ⅱ', 1, '秋', '修得'],
      ['解析学Ⅰ', 1, '春', '修得'],
      ['線形代数学Ⅰ', 1, '春', '修得'],
    ],
  )
  const [result, unknown, needsClass] = store.messages.slice(-3).map(({ 内容 }) => 内容)
  assert.equal(
    result.文,
    '1年の科目を4件登録しました（春学期3件，秋学期1件）．続けて次の学年を送るか，すべて送り終えたら「以上」と送ってください．',
  )
  assert.deepEqual(unknown.入力欄, {
    学年: 1,
    学期: null,
    科目名: 'Academic English for Science 2',
  })
  assert.equal(
    unknown.文,
    '「Academic English for Science 2」がデータベースに見つかりませんでした．科目名を間違えた場合は，この入力欄は使わずに，学年（または学年・学期）と正しい科目名をもう一度送ってください．\n例）1年\n正しい科目名',
  )
  assert.match(needsClass.文, /\n例）1年\n建学の精神とキリスト教 クラス501$/u)

  store.sendMessage('1年\n建学の精神とキリスト教 クラス505')
  assert.match(store.messages.at(-1).内容.文, /^1年の科目を1件登録しました（秋学期1件）．/u)

  // 再読み込みしても，学期を選ぶ入力欄を表示する
  const restoredPinia = createPinia()
  const restored = useStore(restoredPinia)
  assert.equal(restored.restoreState(), true)
  assert.deepEqual(restored.messages, store.messages)
  const { default: ChatPanel } = await vite.ssrLoadModule('/src/components/ChatPanel.vue')
  const html = await renderToString(createSSRApp(ChatPanel).use(restoredPinia))
  assert.match(html, /1年の修得済み科目/u)
  assert.match(html, /春学期<\/option>.*秋学期<\/option>/u)

  const manual = manualCourse({
    科目名: 'Academic English for Science 2',
    学年: 1,
    学期: '秋',
    開講曜日: null,
    開講講時: null,
    修得状況: '修得',
  })
  assert.equal(store.addManualCourse(manual), 'できる')
  const count = store.messages.length
  store.sendMessage('1年\nAcademic English for Science 2')
  assert.deepEqual(systemTexts(store, count), [])
})

test('学年だけの入力では、現在より前の学期でない科目を登録せずに伝える', () => {
  const store = useStore(createPinia())
  store.initState(affiliation, 2, '9月')
  const names = ['春', '秋'].map(
    (term) =>
      store.courseData.データベース.find(
        (row) => row.配当年次 === 2 && row.開講期間 === term && row.クラス == null,
      ).科目名,
  )
  let count = store.messages.length
  store.sendMessage(`2年\n${names.join('\n')}\n${names[1]}`)
  assert.deepEqual(
    store.records.map((row) => [row.学年, row.学期]),
    [[2, '春']],
  )
  assert.deepEqual(systemTexts(store, count), [
    '2年の科目を1件登録しました（春学期1件）．続けて次の学年を送るか，すべて送り終えたら「以上」と送ってください．',
    `${names[1]}は2年秋学期の科目のため，まだ登録できません．`,
  ])

  count = store.messages.length
  store.sendMessage(`2年\n${names[1]}`)
  assert.deepEqual(systemTexts(store, count), [
    `${names[1]}は2年秋学期の科目のため，まだ登録できません．`,
  ])
})

test('1行目が読み取れない場合や、現在より前でない場合は送り直しを求める', () => {
  for (const [year, month, input] of [
    [1, '4月', '1年'],
    [2, '4月', '2年'],
    [2, '9月', '3年'],
    [2, '4月', '3年'],
    [2, '4月', 'あいう'],
  ]) {
    const store = useStore(createPinia())
    store.initState(affiliation, year, month)
    store.sendMessage(`${input}\n情報工学概論Ⅰ`)
    assert.deepEqual(store.records, [])
    assert.equal(
      store.messages.at(-1).内容.文,
      '1行目に現在より前の学年（例：1年）または学年・学期（例：1年春学期）を書いて送り直してください．',
    )
  }
})

test('「以上」の後は質問への回答を文と表で保存する', () => {
  const store = start()
  store.sendMessage('以上')
  store.sendMessage('情報工学概論Ⅰの概要')

  assert.equal(store.meta.修得済み科目の入力状況, '完了')
  const [question, answer] = store.messages.slice(-2)
  assert.equal(question.送信者, 'ユーザー')
  assert.equal(answer.送信者, 'システム')
  assert.match(answer.内容.文, /情報工学概論/u)
  assert.ok(answer.内容.表.length > 0)
  assert.equal(answer.内容.入力欄, null)
  assert.equal(answer.内容.時間割案, null)
})

// チャット欄を描画した HTML（コメント，開発用の属性，タグの前後の空白を除く）
async function renderChat(pinia) {
  const { default: ChatPanel } = await vite.ssrLoadModule('/src/components/ChatPanel.vue')
  const html = await renderToString(createSSRApp(ChatPanel).use(pinia))
  return html
    .replace(/<!--.*?-->| data-v-[\w-]+(?:="[^"]*")?/gu, '')
    .replace(/\s*(<[^>]+>)\s*/gu, '$1')
}

// 表の行ごとの [文, 横に結合する数, 縦に結合する数, 色が付くか] の一覧
function readCells(html, section) {
  const [, body] = html.match(new RegExp(`<${section}[^>]*>(.*?)</${section}>`, 'u'))
  return [...body.matchAll(/<tr[^>]*>(.*?)<\/tr>/gu)].map(([, row]) =>
    [...row.matchAll(/<t[hd]([^>]*)>(.*?)<\/t[hd]>/gu)].map(([, attributes, text]) => [
      text,
      Number(attributes.match(/colspan="(\d+)"/u)[1]),
      Number(attributes.match(/rowspan="(\d+)"/u)[1]),
      attributes.includes('chat-panel-table-short'),
    ]),
  )
}

test('不足単位表を，仕様書5章と同じ入れ子の見出しの表として描く', async () => {
  const pinia = createPinia()
  const store = start(pinia)
  store.sendMessage('1年春学期\n情報工学概論Ⅰ')
  store.sendMessage('以上')
  store.sendMessage('卒業まであと何単位？')
  const html = await renderChat(pinia)
  assert.match(html, /修得単位／必要単位（時間割の科目をすべて修得した場合の見込み）/u)
  assert.deepEqual(
    readCells(html, 'thead').map((row) => row.map((cell) => cell.slice(0, 3))),
    [
      [
        ['必修', 1, 4],
        ['選択', 10, 1],
        ['合計', 1, 4],
      ],
      [
        ['A', 6, 1],
        ['B', 3, 1],
        ['C', 1, 3],
      ],
      [
        ['Ⅰ', 5, 1],
        ['Ⅱ', 1, 2],
        ['Ⅰ', 1, 2],
        ['Ⅱ', 1, 2],
        ['Ⅲ', 1, 1],
      ],
      [
        ['1a', 1, 1],
        ['1b', 1, 1],
        ['1c', 1, 1],
        ['1d', 1, 1],
        ['2', 1, 1],
        ['同志社科目', 1, 1],
      ],
    ],
  )
  const values = new Map(
    store.messages.at(-1).内容.表[0].区分表.map((row) => [row.区分, row.修得単位数]),
  )
  const cell = (category, required, width, height, short) => [
    `${values.get(category)}/${required}`,
    width,
    height,
    short,
  ]
  assert.deepEqual(readCells(html, 'tbody'), [
    [
      cell('必修', 11, 1, 4, true),
      cell('選択・A・Ⅰ・1a', 2, 1, 1, true),
      cell('選択・A・Ⅰ・1b', 4, 1, 1, true),
      cell('選択・A・Ⅰ・1c', 4, 1, 1, true),
      cell('選択・A・Ⅰ・1d', 10, 1, 1, true),
      cell('選択・A・Ⅰ・2', '－', 1, 1, false),
      cell('選択・A・Ⅱ', '－', 1, 2, false),
      cell('選択・B・Ⅰ', 8, 1, 2, true),
      cell('選択・B・Ⅱ', 4, 1, 2, true),
      cell('選択・B・Ⅲ・同志社科目', 2, 1, 1, true),
      cell('選択・C', '－', 1, 3, false),
      cell('合計', 128, 1, 4, true),
    ],
    [cell('選択・A・Ⅰ', 77, 5, 1, true), cell('選択・B・Ⅲ', 10, 1, 1, true)],
    [cell('選択・A', 86, 6, 1, true), cell('選択・B', 22, 3, 1, true)],
    [cell('選択', 117, 10, 1, true)],
  ])

  const restoredPinia = createPinia()
  assert.equal(useStore(restoredPinia).restoreState(), true)
  assert.equal(await renderChat(restoredPinia), html)
})

test('情報工学専攻の不足単位表は必修・選択・合計の3列にする', async () => {
  const pinia = createPinia()
  const store = useStore(pinia)
  store.initState('情報工学専攻', 1, '4月')
  store.sendMessage('以上')
  store.sendMessage('修了まであと何単位？')
  const html = await renderChat(pinia)
  assert.deepEqual(readCells(html, 'thead'), [
    [
      ['必修', 1, 1, false],
      ['選択', 1, 1, false],
      ['合計', 1, 1, false],
    ],
  ])
  assert.deepEqual(readCells(html, 'tbody'), [
    [
      ['0/8', 1, 1, true],
      ['0/－', 1, 1, false],
      ['0/30', 1, 1, true],
    ],
  ])
})

test('以前の形で保存した不足単位表を表示し、追加する科目がある案にだけ登録ボタンを付ける', async () => {
  const store = start()
  store.sendMessage('以上')
  const table = {
    表題: '不足単位表',
    列: ['区分', '必要単位', '修得単位（見込み）', '不足単位'],
    行: [['1a', 2, 0, 2]],
    行の書式: [{ 深さ: 3, 強調: true, ラベル: null }],
  }
  const addition = { ...course, 学期: '春' }
  for (const [question, 追加する科目の一覧, 外す科目の一覧] of [
    ['追加する科目がない案', [], [addition]],
    ['追加する科目がある案', [addition], []],
  ]) {
    chatAnswers.set(question, {
      文: '以前の回答',
      表: [table],
      時間割案: { 追加する科目の一覧, 外す科目の一覧 },
    })
    store.sendMessage(question)
    const pinia = createPinia()
    assert.equal(useStore(pinia).restoreState(), true)
    const html = await renderChat(pinia)
    assert.match(html, /<th scope="col">修得単位（見込み）<\/th>/u)
    assert.match(html, /<tr class="px-row--warn"><td style="--depth:3;?">1a<\/td>/u)
    assert.equal(html.includes('この案を時間割に登録'), 追加する科目の一覧.length > 0)
  }
})

test('時間割案は対象科目を外してから追加し、件数と登録できなかった理由を伝える', () => {
  const store = start()
  const target = store.courseData.データベース.find((row) => row.科目コード === course.科目コード)
  const [day, periods] = target.開講コマ[0]
  assert.equal(
    store.addManualCourse(manualCourse({ 開講曜日: [day], 開講講時: periods })),
    'できる',
  )
  assert.equal(store.addCourse('春', course), '同じコマに登録済み')

  const removal = { 科目コード: null, クラス: null, 科目名: '手入力科目', 学期: '春' }
  store.registerPlan({
    追加する科目の一覧: [
      { ...course, 学期: '春' },
      { ...course, 学期: '春' },
    ],
    外す科目の一覧: [removal, removal],
    学年: 2,
    時期: '4月',
  })

  assert.equal(store.records.length, 1)
  assert.equal(store.manualCourses.length, 0)
  assert.match(store.messages.at(-1).内容.文, /1件を時間割に登録しました/u)
  assert.match(store.messages.at(-1).内容.文, /1件を時間割から外しました/u)
  assert.match(store.messages.at(-1).内容.文, /情報工学概論Ⅰ：登録済み/u)
})

test('回答の時間割案を保存し、再読み込み後の登録依頼には最新の案を使う', () => {
  const store = start()
  store.sendMessage('以上')
  store.sendMessage('この案で登録')
  assert.match(store.messages.at(-1).内容.文, /登録できる時間割案がありません/u)

  const oldPlan = { 追加する科目の一覧: [], 外す科目の一覧: [] }
  const newPlan = { 追加する科目の一覧: [{ ...course, 学期: '春' }], 外す科目の一覧: [] }
  chatAnswers.set('最初の案', { 文: '最初の時間割案', 表: [], 時間割案: oldPlan })
  chatAnswers.set('新しい案', { 文: '新しい時間割案', 表: [], 時間割案: newPlan })
  store.sendMessage('最初の案')
  store.sendMessage('新しい案')
  store.sendMessage('情報工学概論Ⅰの概要')

  const restored = useStore(createPinia())
  assert.equal(restored.restoreState(), true)
  assert.deepEqual(restored.messages, store.messages)
  assert.deepEqual(restored.messages.findLast((message) => message.内容.時間割案).内容.時間割案, {
    ...newPlan,
    学年: 2,
    時期: '4月',
  })
  restored.sendMessage('この案で登録してください。')
  assert.deepEqual(restored.records, [{ 学年: 2, 学期: '春', ...course, 修得状況: '履修中' }])
})

for (const [planPeriod, advances] of [
  ['同じ学年の前の時期', 1],
  ['前の学年の同じ時期', 2],
]) {
  test(`${planPeriod}の時間割案は、再読み込み後もボタンとチャットの両方で登録を防ぐ`, () => {
    const store = start()
    store.sendMessage('以上')
    const autumnCourse = store.courseData.データベース.find((row) => row.開講期間 === '秋')
    const plan = {
      追加する科目の一覧: [
        { 科目コード: autumnCourse.科目コード, クラス: autumnCourse.クラス, 学期: '秋' },
      ],
      外す科目の一覧: [{ 科目コード: null, クラス: null, 科目名: '手入力科目', 学期: '秋' }],
    }
    chatAnswers.set('以前の案', { 文: '以前の時間割案', 表: [], 時間割案: plan })
    store.sendMessage('以前の案')

    for (let index = 0; index < advances; index++) store.advanceTerm([])
    assert.equal(
      store.addManualCourse(
        manualCourse({
          学年: store.meta.現在の学年,
          学期: '秋',
          開講曜日: ['集中'],
          開講講時: null,
        }),
      ),
      'できる',
    )

    const restored = useStore(createPinia())
    assert.equal(restored.restoreState(), true)
    const restoredPlan = restored.messages.findLast((message) => message.内容.時間割案).内容
      .時間割案
    assert.deepEqual(restoredPlan, { ...plan, 学年: 2, 時期: '4月' })
    const notice =
      'この案は2年4月に作成した案のため登録できません．もう一度，時間割の作成を依頼してください．'

    restored.registerPlan(restoredPlan)
    assert.equal(restored.messages.at(-1).内容.文, notice)
    assert.deepEqual(restored.records, [])
    assert.deepEqual(restored.manualCourses, store.manualCourses)

    restored.sendMessage('この案で登録して')
    assert.equal(restored.messages.at(-1).内容.文, notice)
    assert.deepEqual(restored.records, [])
    assert.deepEqual(restored.manualCourses, store.manualCourses)
  })
}

test('学年・時期がない保存済みの時間割案は、回答を残したまま登録対象から除く', () => {
  const store = start()
  store.sendMessage('以上')
  const snapshot = JSON.parse(saved.get(storageKey))
  const oldPlan = { 追加する科目の一覧: [{ ...course, 学期: '春' }], 外す科目の一覧: [] }
  snapshot.messages.push({
    送信者: 'システム',
    内容: { 文: '旧形式の時間割案です．', 表: [], 入力欄: null, 時間割案: oldPlan },
  })
  saved.set(storageKey, JSON.stringify(snapshot))

  const restored = useStore(createPinia())
  assert.equal(restored.restoreState(), true)
  assert.equal(restored.messages.at(-1).内容.文, '旧形式の時間割案です．')
  assert.equal(restored.messages.at(-1).内容.時間割案, null)

  restored.sendMessage('登録して')
  assert.match(restored.messages.at(-1).内容.文, /登録できる時間割案がありません/u)
  assert.deepEqual(restored.records, [])
})

test('入力完了と次の年の4月に必修を登録し、クラス選択が必要な科目を案内する', () => {
  const store = start()
  requiredCourses.result = {
    登録する科目の一覧: [
      { ...course, 学期: '春' },
      { ...course, 学期: '春' },
    ],
    自分で登録が必要な必修の科目名の一覧: ['卒業論文Ⅰ'],
  }
  store.sendMessage('以上')
  assert.deepEqual(
    requiredCourses.calls.map((args) => args.slice(-2)),
    [[2, '4月']],
  )
  assert.equal(store.records.length, 1)
  assert.match(store.messages.at(-1).内容.文, /入力ありがとうございます．2年の必修科目を1件/u)
  assert.match(store.messages.at(-1).内容.文, /卒業論文Ⅰ.*「集中・インターネット」/u)
  assert.ok(
    store.messages
      .at(-1)
      .内容.文.endsWith(
        [
          '\n\nこのチャットでは履修について，以下のような質問ができます．',
          '・ＣプログラミングⅠの概要を教えて',
          '・ＣプログラミングⅠの得点分布は？',
          '・プログラミングを学べる授業は？',
          '・今年の時間割を組んで',
          '・金曜を空けて',
          '・この時間割で大丈夫？',
          '・卒業まであと何単位？',
        ].join('\n'),
      ),
  )

  const nextCourse = store.courseData.データベース.find((row) => row.科目名 === '解析学Ⅰ')
  requiredCourses.result = {
    登録する科目の一覧: [
      { 科目コード: nextCourse.科目コード, クラス: nextCourse.クラス, 学期: '春' },
    ],
    自分で登録が必要な必修の科目名の一覧: [],
  }
  store.advanceTerm([{ ...course, 修得状況: '修得' }])
  assert.equal(requiredCourses.calls.length, 1)
  store.advanceTerm([])
  assert.deepEqual(
    requiredCourses.calls.map((args) => args.slice(-2)),
    [
      [2, '4月'],
      [3, '4月'],
    ],
  )
  assert.ok(store.records.some((row) => row.学年 === 3 && row.科目コード === nextCourse.科目コード))
  assert.equal(store.messages.at(-1).内容.文, '3年の必修科目を1件，時間割に登録しました．')
})

test('時間割の科目追加は登録結果を返し、重複とコマ衝突を防ぐ', () => {
  const store = start()
  assert.equal(store.addCourse('春', course), 'できる')
  assert.equal(store.addCourse('春', course), '登録済み')
  assert.equal(store.addCourse('春', { 科目コード: 0, クラス: null }), null)
  assert.equal(store.records.length, 1)
  store.removeCourse('春', course)
  assert.equal(store.records.length, 0)

  assert.equal(store.addManualCourse(manualCourse()), 'できる')
  assert.equal(store.addManualCourse(manualCourse()), '登録済み')
  assert.equal(
    store.addManualCourse(manualCourse({ 科目名: '同じコマの手入力科目' })),
    '同じコマに登録済み',
  )
  assert.equal(store.manualCourses.length, 1)
  store.removeCourse('春', '手入力科目')
  assert.equal(store.manualCourses.length, 0)

  for (let index = 0; index < 15; index++) {
    assert.equal(
      store.addManualCourse(
        manualCourse({ 科目名: `集中講義${index}`, 開講曜日: ['集中'], 開講講時: null }),
      ),
      'できる',
    )
  }
  assert.equal(store.addManualCourse(manualCourse()), '上限超過')
})

test('学期更新で修得状況を反映し、終了した学期を変更せずに状態を復元する', () => {
  const store = start()
  assert.equal(store.addCourse('春', course), 'できる')
  assert.equal(
    store.addManualCourse(manualCourse({ 開講曜日: ['集中'], 開講講時: null })),
    'できる',
  )
  store.sendMessage('以上')
  store.advanceTerm([
    { ...course, 科目名: '情報工学概論Ⅰ', 修得状況: '修得' },
    { 科目コード: null, クラス: null, 科目名: '手入力科目', 修得状況: '落単' },
  ])
  assert.equal(store.meta.現在の時期, '9月')
  assert.equal(store.addCourse('春', course), '変更できない学期')
  assert.equal(store.addManualCourse(manualCourse()), '変更できない学期')
  store.removeCourse('春', '手入力科目')

  const restored = useStore(createPinia())
  assert.equal(restored.restoreState(), true)
  assert.equal(restored.records[0].修得状況, '修得')
  assert.equal(restored.manualCourses[0].修得状況, '落単')
  assert.equal(restored.manualCourses[0].開講講時, null)
  assert.deepEqual(restored.messages, store.messages)
  restored.advanceTerm([])
  assert.equal(restored.meta.現在の学年, 3)
  assert.equal(restored.meta.現在の時期, '4月')
})

test('保存がない場合や必須項目が欠けた場合は復元せず、履歴のない旧形式では案内を再表示する', () => {
  assert.equal(useStore(createPinia()).restoreState(), false)
  start()
  const snapshot = JSON.parse(saved.get(storageKey))
  delete snapshot.messages
  saved.set(storageKey, JSON.stringify(snapshot))

  const restored = useStore(createPinia())
  assert.equal(restored.restoreState(), true)
  assert.equal(restored.messages.length, 1)
  assert.match(restored.messages[0].内容.文, /過去に修得した科目を/u)

  const incompleteCourse = manualCourse()
  delete incompleteCourse.単位
  snapshot.manualCourses = [incompleteCourse]
  saved.set(storageKey, JSON.stringify(snapshot))
  assert.equal(useStore(createPinia()).restoreState(), false)
})
