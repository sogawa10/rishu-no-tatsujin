<script setup>
import { computed, ref } from 'vue'
import { useStore } from '../store'
import { getCategoryOptions } from '../logic/credits.js'

// 時間割から開くときは term・day・period を渡す（「集中・インターネット」欄は day と period が null）．
// チャットから開くときは name・grade・term を渡す（term が null の場合は，この入力欄で学期を選ぶ）
const props = defineProps({
  term: { type: [String, null], required: true }, // '春' または '秋'
  day: { type: String, default: null }, // '月'～'土'
  period: { type: Number, default: null }, // 1～7
  name: { type: String, default: null }, // データベースで見つからなかった科目名
  grade: { type: Number, default: null }, // 修得した学年
})
// close：キャンセル（時間割から開いたときのみ），done：登録できた
const emit = defineEmits(['close', 'done'])

const store = useStore()

const fromChat = computed(() => props.name !== null)
const fromIntensive = computed(() => !fromChat.value && props.day === null)

const CATEGORY_KEYS = ['科目区分1', '科目区分2', '科目区分3', '科目区分4']
const options = computed(() => getCategoryOptions(store.courseData.設定ファイル))
// 選択肢がない科目区分（情報工学専攻の3・4）は，欄を表示しない
const categoryKeys = computed(() => CATEGORY_KEYS.filter((key) => options.value[key].length > 0))

// 入力内容（選んでいない項目は null）
const inputName = ref('')
const credits = ref(null)
const categories = ref({ 科目区分1: null, 科目区分2: null, 科目区分3: null, 科目区分4: null })
const intensiveDay = ref(null) // '集中' または 'インターネット'

const selectedTerm = ref(null) // '春' または '秋'（term が null の場合に選ぶ）
const courseTerm = computed(() => props.term ?? selectedTerm.value)

// 選べる学期：修得した学年の，現在より前の学期
const pastTerms = computed(() => {
  const { 現在の学年: year, 現在の時期: month } = store.meta
  if (props.grade < year) return ['春', '秋']
  return props.grade === year && month === '9月' ? ['春'] : []
})

const courseName = computed(() => (fromChat.value ? props.name : inputName.value.trim()))

const canSubmit = computed(
  () =>
    courseName.value !== '' &&
    courseTerm.value !== null &&
    credits.value !== null &&
    categories.value.科目区分1 !== null &&
    (!fromIntensive.value || intensiveDay.value !== null),
)

// 登録できなかったときに表示する文
const error = ref(null)
// 登録できたあとは入力欄を消す（チャットに残った入力欄から二重に登録しないようにする）
const registered = ref(false)

// 登録できるかどうかは addManualCourse が確かめ，結果（「できる」「上限超過」など）を返す
function submit() {
  // 過去に修得した科目（チャット）は，開講曜日・開講講時を持たない
  let days = null
  let periods = null
  if (fromIntensive.value) {
    days = [intensiveDay.value]
  } else if (!fromChat.value) {
    days = [props.day]
    periods = [props.period]
  }

  const result = store.addManualCourse({
    科目名: courseName.value,
    単位: credits.value,
    ...categories.value,
    学年: fromChat.value ? props.grade : store.meta.現在の学年,
    学期: courseTerm.value,
    開講曜日: days,
    開講講時: periods,
    修得状況: fromChat.value ? '修得' : '履修中',
  })

  if (result === 'できる') {
    registered.value = true
    emit('done')
  } else {
    error.value = `${courseName.value}は登録できません：${result}`
  }
}
</script>

<template>
  <p v-if="registered" class="manual-form manual-form-done">「{{ courseName }}」を登録しました．</p>
  <form v-else class="manual-form" @submit.prevent="submit">
    <template v-if="fromChat">
      <p class="manual-form-info">{{ grade }}年{{ term ? `${term}学期` : '' }}の修得済み科目</p>
      <p class="manual-form-name">{{ name }}</p>
    </template>
    <template v-else>
      <p v-if="!fromIntensive" class="manual-form-info">開講：{{ day }}曜{{ period }}講時</p>
      <label>
        <span class="px-label">科目名</span>
        <input v-model="inputName" type="text" class="px-input" />
      </label>
    </template>

    <div class="manual-form-fields">
      <label v-if="term === null">
        <span class="px-label">学期</span>
        <select v-model="selectedTerm" class="px-select">
          <option :value="null" disabled>未選択</option>
          <option v-for="t in pastTerms" :key="t" :value="t">{{ t }}学期</option>
        </select>
      </label>
      <label v-if="fromIntensive">
        <span class="px-label">開講曜日</span>
        <select v-model="intensiveDay" class="px-select">
          <option :value="null" disabled>未選択</option>
          <option value="集中">集中</option>
          <option value="インターネット">インターネット</option>
        </select>
      </label>
      <label>
        <span class="px-label">単位</span>
        <select v-model="credits" class="px-select">
          <option :value="null" disabled>未選択</option>
          <option :value="1">1</option>
          <option :value="2">2</option>
        </select>
      </label>
      <label v-for="key in categoryKeys" :key="key">
        <span class="px-label">{{ key }}</span>
        <select v-model="categories[key]" class="px-select">
          <!-- 科目区分1は必ず選ぶ．2～4は値がない科目もある -->
          <option :value="null" :disabled="key === '科目区分1'">
            {{ key === '科目区分1' ? '未選択' : 'なし' }}
          </option>
          <option v-for="value in options[key]" :key="value" :value="value">{{ value }}</option>
        </select>
      </label>
    </div>

    <p v-if="error" class="manual-form-error" role="alert">{{ error }}</p>

    <div class="manual-form-buttons">
      <button
        v-if="!fromChat"
        type="button"
        class="px-btn px-btn--sm px-btn--ghost"
        @click="emit('close')"
      >
        一覧に戻る
      </button>
      <button
        type="submit"
        class="px-btn px-btn--sm px-btn--mint manual-form-submit"
        :disabled="!canSubmit"
      >
        登録
      </button>
    </div>
  </form>
</template>

<style scoped>
/* ダイアログの枠は持たない（SlotDialog とチャットの中に置いて使う） */
.manual-form {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
  margin: 0;
  white-space: normal; /* 吹き出しの中に置いても，余分な改行が出ないようにする */
}
.manual-form p {
  margin: 0;
}
.manual-form-info {
  font-size: var(--fs-sm);
  color: var(--color-text-sub);
}
.manual-form-name {
  overflow-wrap: anywhere;
}
.manual-form-fields {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: var(--sp-2);
}
.manual-form .manual-form-error {
  font-size: var(--fs-sm);
  color: var(--red-dark);
}
.manual-form-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-2);
}
.manual-form-submit {
  margin-left: auto;
}
</style>
