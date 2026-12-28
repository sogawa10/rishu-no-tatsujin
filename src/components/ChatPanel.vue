<script setup>
// 履修相談チャットエリア（仕様書 2章・機能1～5）
// store の messages（会話の履歴）を表示し，入力文を store の sendMessage に渡す
//
// messages の1件の形（仕様書 6章 store のデータ）
//   { 送信者, 内容: { 文, 表, 入力欄, 時間割案 } }
//   送信者     ：'ユーザー' または 'システム'
//   内容.文    ：string または null
//   内容.表    ：[{ 表題, 列, 行, 行の書式?, ラベル? }]（answerChat の出力の「表」と同じ形．ないときは空の配列）
//               行の書式：行ごとの { 深さ, 強調, ラベル }，ラベル：表題の横に付ける難易度ラベル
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

// 登録ボタンを表示する時間割案か（追加する科目か外す科目が1つ以上ある案だけ）
function canRegisterPlan(plan) {
  return Boolean(plan?.追加する科目の一覧.length || plan?.外す科目の一覧.length)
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

// メッセージが増えたら，一番下までスクロールする
const log = ref(null)
watch(
  () => store.messages.length,
  async () => {
    await nextTick()
    if (log.value) log.value.scrollTop = log.value.scrollHeight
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
            <table class="chat-panel-table">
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
  max-width: none;
}

.chat-panel-text {
  margin: 0;
}

/* ---- 表 ---- */
.chat-panel-table-wrap {
  margin-top: var(--sp-2);
  overflow-x: auto;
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
.chat-panel-table tbody tr:nth-child(even) {
  background: var(--purple-100);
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
