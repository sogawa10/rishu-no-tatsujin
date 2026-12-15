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
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  const storeModule = await vite.ssrLoadModule('/src/store/index.js')
  useStore = storeModule.useStore
})

beforeEach(() => saved.clear())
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

  store.sendMessage('1年春学期\n情報工学概論Ⅰ、未登録演習、卒業論文Ｉ')
  const [confirmation, unknownCourse, classCandidates] = store.messages.slice(-3)
  assert.match(confirmation.内容.文, /1年春学期の科目を1件登録しました/u)
  assert.deepEqual(unknownCourse.内容.入力欄, { 学年: 1, 学期: '春', 科目名: '未登録演習' })
  assert.match(classCandidates.内容.文, /クラス14/u)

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
  store.sendMessage('1年春学期\n情報工学概論Ⅰ、解析学Ⅰ、情報工学概論Ⅰ')

  assert.equal(store.records.length, 2)
  assert.deepEqual(store.messages.at(-1), {
    送信者: 'システム',
    内容: {
      文: '1年春学期の科目を2件登録しました．続けて次の学期を送るか，すべて送り終えたら「以上」と送ってください．',
      表: [],
      入力欄: null,
    },
  })

  const messageCount = store.messages.length
  store.sendMessage('1年春学期\n情報工学概論Ⅰ、解析学Ⅰ')
  assert.equal(store.records.length, 2)
  assert.deepEqual(
    store.messages.slice(messageCount).map((message) => message.送信者),
    ['ユーザー'],
  )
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
  assert.deepEqual(restored.messages, [])
  restored.advanceTerm([])
  assert.equal(restored.meta.現在の学年, 3)
  assert.equal(restored.meta.現在の時期, '4月')
})

test('保存がない場合や必須項目が欠けた場合は復元せず、入力中の保存からは案内を再表示する', () => {
  assert.equal(useStore(createPinia()).restoreState(), false)
  start()

  const restored = useStore(createPinia())
  assert.equal(restored.restoreState(), true)
  assert.match(restored.messages[0].内容.文, /過去に修得した科目を/u)

  const snapshot = JSON.parse(saved.get(storageKey))
  const incompleteCourse = manualCourse()
  delete incompleteCourse.単位
  snapshot.manualCourses = [incompleteCourse]
  saved.set(storageKey, JSON.stringify(snapshot))
  assert.equal(useStore(createPinia()).restoreState(), false)
})
