// 結合テストで使う，画面の操作と読み取りの関数
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, beforeEach } from 'vitest'
import App from '../src/App.vue'
import { useStore } from '../src/store/index.js'

export const INTELLIGENT = 'インテリジェント情報工学科'
export const SYSTEM_DESIGN = '情報システムデザイン学科'
export const GRADUATE = '情報工学専攻'
export const PROGRAMS = [INTELLIGENT, SYSTEM_DESIGN, GRADUATE]
export const STORAGE_KEY = 'rishu-no-tatsujin'

const WEEKDAYS = ['月', '火', '水', '木', '金', '土']
let current = null

beforeEach(() => localStorage.clear())
afterEach(() => close())

function close() {
  current?.unmount()
  current = null
}

const textOf = (wrapper) => wrapper.text().replace(/\s+/gu, ' ').trim()

function findByText(wrapper, selector, text) {
  const found = wrapper.findAll(selector).filter((item) => textOf(item) === text)
  if (found.length !== 1) throw new Error(`「${text}」が${found.length}件あります`)
  return found[0]
}

// アプリを開く（開いているアプリがあれば閉じるので，再読み込みにも使う）
export async function openApp() {
  close()
  const pinia = createPinia()
  const wrapper = mount(App, { global: { plugins: [pinia] }, attachTo: document.body })
  current = wrapper
  await flushPromises()
  return createPage(wrapper, useStore(pinia))
}

// 保存データを消し，初回設定を終えたアプリを開く．past は過去の科目として送る文の一覧，finish は「以上」まで送るか
export async function startApp(program, year, month, { past = [], finish = true } = {}) {
  localStorage.clear()
  const page = await openApp()
  await page.setup(program, year, month)
  for (const text of past) await page.send(text)
  if (finish) await page.send('以上')
  return page
}

function createPage(wrapper, store) {
  const dialog = () => wrapper.find('[role="dialog"]')
  const button = (text, within = wrapper) => findByText(within, 'button', text)

  // チャットの発言を { 文, 表, 入力欄, 登録ボタン } の形で読む
  const readMessage = (row) => ({
    文: row.find('.chat-panel-text').exists()
      ? row.find('.chat-panel-text').element.textContent
      : null,
    表: row.findAll('table').map(readTable),
    入力欄: row.find('.manual-form').exists() ? row.find('.manual-form') : null,
    登録ボタン: row.find('.chat-panel-plan').exists() ? row.find('.chat-panel-plan') : null,
  })
  const messageRows = () => wrapper.findAll('.chat-panel-row')
  const systemReplies = (from) =>
    messageRows()
      .slice(from)
      .filter((row) => !row.classes('chat-panel-row--me'))
      .map(readMessage)

  const page = {
    wrapper,
    store,
    dialog,
    button,

    // ---- 初回設定 ----
    async chooseSetup({ program, year, month }) {
      if (program) await dialog().find('select').setValue(program)
      if (year) await dialog().find(`input[name="setup-dialog-grade"][value="${year}"]`).setValue()
      if (month) await dialog().find(`input[name="setup-dialog-term"][value="${month}"]`).setValue()
    },
    async setup(program, year, month) {
      await page.chooseSetup({ program, year, month })
      await dialog().trigger('submit')
    },

    // ---- チャット ----
    messageCount: () => messageRows().length,
    replies: (from = 0) => systemReplies(from),
    // 送信して，増えたシステムの発言を返す
    async send(text) {
      const from = messageRows().length
      await wrapper.find('.chat-panel textarea').setValue(text)
      await wrapper.find('.chat-panel-input').trigger('submit')
      await flushPromises()
      return systemReplies(from)
    },
    // 質問して，1件の回答を返す
    async ask(question) {
      const replies = await page.send(question)
      if (replies.length !== 1) throw new Error(`回答が${replies.length}件です：${question}`)
      return replies[0]
    },
    // 「この案を時間割に登録」を押して，結果の発言を返す
    async registerPlan(reply) {
      const from = messageRows().length
      await reply.登録ボタン.trigger('click')
      return systemReplies(from)[0].文
    },

    // ---- ヘッダー ----
    meta: () => wrapper.findAll('.header-meta span').map(textOf),
    shortageText: () => textOf(wrapper.find('.header-shortage')),
    shortage: () => Number(wrapper.find('.header-credits').text()),

    // ---- 時間割 ----
    tab: (term) => button(`${term}学期`),
    credits: () =>
      wrapper.find('.timetable-credits').exists()
        ? textOf(wrapper.find('.timetable-credits'))
        : null,
    // 表示中の学期のマスの科目（「木3-5 情報工学実験Ⅰ」の形）
    cells: () =>
      wrapper.findAll('.timetable-grid .timetable-course').map((cell) => {
        // 「行 / 列 / span 高さ」
        const [row, column, height] = cell.element.style.gridArea.match(/\d+/gu).map(Number)
        const period = row - 1
        const last = period + height - 1
        const slot = `${WEEKDAYS[column - 2]}${period}${last > period ? `-${last}` : ''}`
        return `${slot} ${cell.find('.timetable-course-name').text()}`
      }),
    intensive: () =>
      wrapper
        .findAll('.timetable-course--inline')
        .map((course) => course.find('span:nth-of-type(2)').text()),
    // 表示中の学期の科目名（マスと「集中・インターネット」欄）
    courseNames: () => [
      ...new Set(page.cells().map((cell) => cell.slice(cell.indexOf(' ') + 1))),
      ...page.intensive(),
    ],
    async openSlot(day, period) {
      await wrapper.find(`button[aria-label="${day}曜${period}限の科目を追加"]`).trigger('click')
    },
    async openIntensive() {
      await wrapper.find('.timetable-intensive-add').trigger('click')
    },
    // 科目一覧の科目を { 科目, 区分, 単位, ラベル } の形で読む
    slotCourses: () =>
      dialog()
        .findAll('.slot-course')
        .map((item) => ({
          科目: item.find('.slot-course-info > div:nth-child(2)').text(),
          区分: item.find('.slot-course-category').text(),
          単位: item.find('.slot-course-meta > span').text(),
          ラベル: item.find('.px-badge').exists() ? item.find('.px-badge').text() : null,
        })),
    // 科目一覧の「登録」を押す．登録できなければ理由の文を返す
    async addFromList(name) {
      await dialog().find(`button[aria-label="${name}を登録"]`).trigger('click')
      return page.closeWithError()
    },
    async closeWithError() {
      if (!dialog().exists()) return null
      const message = dialog().find('[role="alert"]').text()
      await button('閉じる', dialog()).trigger('click')
      return message
    },
    async add(day, period, name) {
      if (day === null) await page.openIntensive()
      else await page.openSlot(day, period)
      return page.addFromList(name)
    },
    async remove(name) {
      await wrapper.find(`button[aria-label="${name}を削除"]`).trigger('click')
    },
    // データベースにない科目を，時間割から登録する．登録できなければ理由の文を返す
    async addManual(day, period, values) {
      if (day === null) await page.openIntensive()
      else await page.openSlot(day, period)
      await button('データベースにない科目を登録', dialog()).trigger('click')
      const form = dialog().find('.manual-form')
      await page.fillManualForm(form, values)
      await form.trigger('submit')
      return page.closeWithError()
    },
    // 入力欄を，欄の名前と値の組で埋める
    async fillManualForm(form, values) {
      for (const [name, value] of Object.entries(values)) {
        const field = form.findAll('label').find((label) => label.find('.px-label').text() === name)
        await field.find('input, select').setValue(value)
      }
    },

    // ---- 次の学期へ ----
    // failed の科目は落単，それ以外は修得にして進む
    async advance(failed = []) {
      await button('次の学期へ').trigger('click')
      if (dialog().find('.next-term-bulk').exists()) {
        await button('すべて修得', dialog()).trigger('click')
      }
      for (const name of failed) {
        const course = dialog()
          .findAll('.next-term-course')
          .find((item) => item.find('.next-term-info > div:nth-child(2)').text() === name)
        await course.find('input[value="落単"]').setValue()
      }
      await dialog().trigger('submit')
    },
  }
  return page
}

// 表を読む．不足単位表は見出しと値をつなげて { 区分: 値 } にする
function readTable(table) {
  const caption = table.find('caption')
  const result = {
    表題: caption.text().match(/【\s*(.*?)\s*】/u)[1],
    ラベル: caption.find('.px-badge').exists() ? caption.find('.px-badge').text() : null,
  }
  if (table.classes('chat-panel-table--nested')) return { ...result, ...readNestedTable(table) }

  return {
    ...result,
    列: table.findAll('th').map(textOf),
    行: table
      .findAll('tbody tr')
      .filter((row) => !row.find('.chat-panel-table-empty').exists())
      .map((row) =>
        row.findAll('td').map((cell) => {
          const copy = cell.element.cloneNode(true)
          copy.querySelector('.px-badge')?.remove()
          return copy.textContent.trim()
        }),
      ),
    行のラベル: table
      .findAll('tbody tr')
      .filter((row) => !row.find('.chat-panel-table-empty').exists())
      .map((row) => (row.find('.px-badge').exists() ? row.find('.px-badge').text() : null)),
  }
}

// 結合されたマスを，左上の行・列と大きさにそろえる
function placeCells(section) {
  const used = new Set()
  return section.findAll('tr').flatMap((row, y) => {
    let x = 0
    return row.findAll('th, td').map((cell) => {
      while (used.has(`${x},${y}`)) x++
      const width = Number(cell.attributes('colspan'))
      const height = Number(cell.attributes('rowspan'))
      for (let i = 0; i < width; i++) {
        for (let j = 0; j < height; j++) used.add(`${x + i},${y + j}`)
      }
      return { x, y, width, height, cell }
    })
  })
}

function readNestedTable(table) {
  const heads = placeCells(table.find('thead'))
  const values = placeCells(table.find('tbody'))
  const depth = table.findAll('thead tr').length
  const categories = {}
  const short = []
  for (const head of heads) {
    const parents = heads.filter(
      (other) =>
        other.y < head.y && other.x <= head.x && other.x + other.width >= head.x + head.width,
    )
    const name = [...parents, head].map(({ cell }) => cell.text()).join('・')
    // 一番下の区分の値は1行目にあり，その上の区分の値は，上の見出しほど下の行にある
    const lowest = !heads.some(
      (other) => other.y > head.y && other.x >= head.x && other.x < head.x + head.width,
    )
    const y = lowest ? 0 : depth - 1 - head.y
    const { cell } = values.find((value) => value.x === head.x && value.y === y)
    categories[name] = cell.text()
    if (cell.classes('chat-panel-table-short')) short.push(name)
  }
  return { 区分: categories, 不足がある区分: short }
}
