<script setup>
// 履修相談チャットエリア（仕様書 2章・機能1～5）
// store の messages（会話の履歴）を表示し，入力文を store の sendMessage に渡す
//
// messages の1件の形（仕様書 6章 store のデータ）
//   { 送信者, 内容: { 文, 表, 入力欄, 時間割案 } }
//   送信者     ：'ユーザー' または 'システム'
//   内容.文    ：string または null
//   内容.表    ：[{ 表題, 列, 行, 行の書式?, ラベル?, 区分表? }]（answerChat の出力の「表」と同じ形．ないときは空の配列）
//               行の書式：行ごとの { 深さ, 強調, ラベル }，ラベル：表題の横に付ける難易度ラベル
//               区分表：不足単位表の { 区分, 必要単位数, 修得単位数, 不足単位数 } の一覧（列・行の代わりに持つ）
//   内容.入力欄：{ 科目名, 学年, 学期 } または null
//               registerPastCourses で見つからなかった科目の入力欄（ManualCourseForm）に渡す値．
//               学期が null の場合は，入力欄で学期を選ぶ
//   内容.時間割案：{ 追加する科目の一覧, 外す科目の一覧, 学年, 時期 } または null
//               「この案を時間割に登録」ボタンで store の registerPlan にそのまま渡す
import { computed, nextTick, ref, watch } from 'vue'
import { useStore } from '../store'
import ManualCourseForm from './ManualCourseForm.vue'

const store = useStore()

// 過去に修得した科目を入力している途中か（初回設定の前は meta が null）
const enteringPastCourses = computed(() => store.meta?.修得済み科目の入力状況 === '入力中')

const placeholder = computed(() =>
  enteringPastCourses.value
    ? '例）1年\nＣプログラミングⅠ\n線形代数学Ⅰ\n（すべて送り終えたら「以上」）'
    : '例）この時間割で大丈夫？',
)

const text = ref('')
const canSend = computed(() => store.meta !== null && text.value.trim() !== '')

function send() {
  if (!canSend.value) return
  store.sendMessage(text.value.trim())
  text.value = ''
}

// Enter で送信，Shift + Enter で改行．日本語の変換を確定する Enter では送信しない
function onKeydown(event) {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
  event.preventDefault()
  send()
}

// 登録ボタンを表示する時間割案か（追加する科目が1つ以上ある案だけ）
function canRegisterPlan(plan) {
  return Boolean(plan?.追加する科目の一覧.length)
}

// 区分表を，仕様書5章と同じ入れ子の見出しの表にする．
// 見出し・値とも，行ごとのマス { 文, 横, 縦, 不足 } の一覧（横・縦は結合するマスの数）
function nestCategories(rows) {
  const nodes = new Map()
  const top = []
  for (const row of rows) {
    const names = row.区分.split('・')
    const node = { 名前: names.at(-1), 深さ: names.length, row, 下位: [] }
    const parent = nodes.get(names.slice(0, -1).join('・'))
    ;(parent?.下位 ?? top).push(node)
    nodes.set(row.区分, node)
  }

  const depth = Math.max(...[...nodes.values()].map((node) => node.深さ))
  const 見出し = Array.from({ length: depth }, () => [])
  const 値 = Array.from({ length: depth }, () => [])
  const countLowest = (node) => node.下位.reduce((sum, child) => sum + countLowest(child), 0) || 1
  const place = (node) => {
    const lowest = node.下位.length === 0
    const size = { 横: countLowest(node), 縦: lowest ? depth - node.深さ + 1 : 1 }
    const { 必要単位数, 修得単位数, 不足単位数 } = node.row
    見出し[node.深さ - 1].push({ 文: node.名前, ...size })
    値[lowest ? 0 : depth - node.深さ].push({
      文: `${修得単位数}/${必要単位数 ?? '－'}`,
      不足: 不足単位数 > 0,
      ...size,
    })
    node.下位.forEach(place)
  }
  top.forEach(place)
  return { 見出し, 値 }
}

// 難易度ラベルのバッジ（SlotDialog と同じ見た目）
const LABEL_CLASSES = {
  おすすめ: 'px-badge--recommend',
  高難易度: 'px-badge--difficult',
  データ不足: 'px-badge--nodata',
}

function rowLabel(table, index) {
  return table.行の書式?.[index]?.ラベル
}

// メッセージが増えたら，増えた中で最初のシステムの発言の先頭までスクロールする．
// 最初の表示と，システムの発言が増えていないときは，一番下までスクロールする
const SCROLL_MARGIN = 8 // 発言の上に残す余白（px）
const log = ref(null)
watch(
  () => store.messages.length,
  async (length, oldLength = length) => {
    await nextTick()
    if (!log.value) return
    const index = store.messages.findIndex(
      (message, i) => i >= oldLength && message.送信者 === 'システム',
    )
    if (index === -1) {
      log.value.scrollTop = log.value.scrollHeight
      return
    }
    const top = log.value.children[index].getBoundingClientRect().top
    log.value.scrollTop += top - log.value.getBoundingClientRect().top - SCROLL_MARGIN
  },
  { immediate: true },
)
</script>

<template>
  <section class="px-window chat-panel" aria-labelledby="chat-panel-title">
    <h2 id="chat-panel-title" class="px-window__title">履修相談</h2>

    <!-- 会話の履歴．多いときは，この中だけをスクロールする -->
    <div ref="log" class="chat-panel-log" aria-live="polite">
      <div
        v-for="(message, i) in store.messages"
        :key="i"
        class="chat-panel-row"
        :class="{ 'chat-panel-row--me': message.送信者 === 'ユーザー' }"
      >
        <div
          class="px-bubble"
          :class="{
            'px-bubble--me': message.送信者 === 'ユーザー',
            'chat-panel-bubble--wide': message.内容?.表?.length || message.内容?.入力欄,
          }"
        >
          <p v-if="message.内容?.文" class="chat-panel-text">{{ message.内容.文 }}</p>

          <!-- 表（不足単位表，得点分布など）．横に長いときは，表だけを横にスクロールする -->
          <div v-for="(table, j) in message.内容?.表 ?? []" :key="j" class="chat-panel-table-wrap">
            <table v-if="table.区分表" class="chat-panel-table chat-panel-table--nested">
              <caption>
                【{{
                  table.表題
                }}】
                <span class="chat-panel-table-note"
                  >修得単位／必要単位（時間割の科目をすべて修得した場合の見込み）</span
                >
              </caption>
              <thead>
                <tr v-for="(cells, k) in nestCategories(table.区分表).見出し" :key="k">
                  <th
                    v-for="(cell, l) in cells"
                    :key="l"
                    :scope="cell.横 > 1 ? 'colgroup' : 'col'"
                    :colspan="cell.横"
                    :rowspan="cell.縦"
                  >
                    {{ cell.文 }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(cells, k) in nestCategories(table.区分表).値" :key="k">
                  <td
                    v-for="(cell, l) in cells"
                    :key="l"
                    :class="{ 'chat-panel-table-short': cell.不足 }"
                    :colspan="cell.横"
                    :rowspan="cell.縦"
                  >
                    {{ cell.文 }}
                  </td>
                </tr>
              </tbody>
            </table>
            <table v-else class="chat-panel-table">
              <caption v-if="table.表題">
                【{{
                  table.表題
                }}】<span
                  v-if="LABEL_CLASSES[table.ラベル]"
                  class="px-badge"
                  :class="LABEL_CLASSES[table.ラベル]"
                  >{{ table.ラベル }}</span
                >
              </caption>
              <thead>
                <tr>
                  <th v-for="column in table.列" :key="column" scope="col">{{ column }}</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(row, k) in table.行"
                  :key="k"
                  :class="{ 'px-row--warn': table.行の書式?.[k]?.強調 }"
                >
                  <td
                    v-for="(value, l) in row"
                    :key="l"
                    :style="l === 0 ? { '--depth': table.行の書式?.[k]?.深さ ?? 0 } : null"
                  >
                    {{ value }}
                    <span
                      v-if="l === 0 && LABEL_CLASSES[rowLabel(table, k)]"
                      class="px-badge"
                      :class="LABEL_CLASSES[rowLabel(table, k)]"
                      >{{ rowLabel(table, k) }}</span
                    >
                  </td>
                </tr>
                <tr v-if="table.行.length === 0">
                  <td :colspan="table.列.length" class="chat-panel-table-empty">該当なし</td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- データベースにない科目の入力欄（過去に修得した科目として登録する） -->
          <ManualCourseForm
            v-if="message.内容?.入力欄"
            :name="message.内容.入力欄.科目名"
            :grade="message.内容.入力欄.学年"
            :term="message.内容.入力欄.学期"
          />

          <!-- 時間割案の登録ボタン（結果は store がチャットに追加する） -->
          <button
            v-if="canRegisterPlan(message.内容?.時間割案)"
            class="px-btn px-btn--pink px-btn--sm chat-panel-plan"
            type="button"
            @click="store.registerPlan(message.内容.時間割案)"
          >
            この案を時間割に登録
          </button>
        </div>
      </div>
    </div>

    <form class="chat-panel-input" @submit.prevent="send">
      <textarea
        v-model="text"
        class="px-input chat-panel-textarea"
        :rows="enteringPastCourses ? 4 : 1"
        :placeholder="placeholder"
        :disabled="store.meta === null"
        aria-label="メッセージ"
        @keydown="onKeydown"
      ></textarea>
      <button class="px-btn" type="submit" :disabled="!canSend">送信</button>
    </form>
    <p class="chat-panel-hint">Enter で送信 ／ Shift + Enter で改行</p>
  </section>
</template>

<style scoped>
/* 親（App.vue）の高さいっぱいに広げ，履歴の部分だけをスクロールする */
.chat-panel {
  display: flex;
  flex-direction: column;
  height: calc(100% - var(--px) * 2);
  min-height: 420px;
}
.chat-panel > .px-window__title {
  margin-bottom: var(--sp-2);
  padding-block: var(--sp-1);
}

.chat-panel-log {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: var(--sp-2);
  background: var(--purple-100);
  box-shadow: inset var(--px) var(--px) 0 0 var(--purple-200);
}

.chat-panel-row {
  display: flex;
}
.chat-panel-row--me {
  justify-content: flex-end;
}

/* 表や入力欄がある吹き出しは，横幅いっぱいまで広げる */
.chat-panel-bubble--wide {
  flex: 1;
  min-width: 0;
  max-width: none;
}

.chat-panel-text {
  margin: 0;
}

/* ---- 表 ---- */
.chat-panel-table-wrap {
  margin-top: var(--sp-2);
  overflow-x: auto;
  container-type: inline-size;
}
.chat-panel-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--fs-sm);
  white-space: normal;
}
.chat-panel-table caption {
  text-align: left;
  color: var(--color-text-sub);
}
.chat-panel-table th,
.chat-panel-table td {
  padding: 2px var(--sp-2);
  border: 2px solid var(--color-outline);
  text-align: left;
  vertical-align: top;
}
/* 1列目は，区分の深さに応じて字下げする */
.chat-panel-table td:first-child {
  padding-left: calc(var(--sp-2) + var(--sp-4) * var(--depth, 0));
}
.chat-panel-table th {
  background: var(--purple-300);
  white-space: nowrap;
}
.chat-panel-table:not(.chat-panel-table--nested) tbody tr:nth-child(even) {
  background: var(--purple-100);
}
/* 不足単位表（入れ子の見出しの表） */
.chat-panel-table--nested th,
.chat-panel-table--nested td,
.chat-panel-table--nested td:first-child {
  padding: 2px 1px;
  text-align: center;
  vertical-align: middle;
  white-space: nowrap;
}
/* 列が多い不足単位表は，ノートパソコンの幅では文字を小さくして収める */
@container (max-width: 455px) {
  .chat-panel-table--nested:has(td:nth-child(12)) {
    font-size: var(--fs-xs);
  }
}
.chat-panel-table--nested .chat-panel-table-short {
  background: var(--course-required-bg);
}
.chat-panel-table-note {
  display: block;
  font-size: var(--fs-xs);
}
.chat-panel-table-empty {
  color: var(--color-text-sub);
}

/* ---- 時間割案の登録ボタン ---- */
.chat-panel-plan {
  margin-top: var(--sp-3);
}

/* ---- 入力欄 ---- */
.chat-panel-input {
  display: flex;
  align-items: flex-end;
  gap: var(--sp-2);
  margin-top: var(--sp-3);
}
.chat-panel-input .px-btn {
  flex-shrink: 0;
  white-space: nowrap;
}
.chat-panel-textarea {
  resize: none;
  line-height: 1.5;
}

.chat-panel-hint {
  margin: var(--sp-1) 0 0;
  font-size: var(--fs-xs);
  color: var(--color-text-sub);
}
</style>
