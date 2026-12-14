<script setup>
// 初回設定画面（仕様書 図2・機能1）
// 所属・現在の学年・現在の時期を入力し，store の initState に渡す
import { computed, ref, watch } from 'vue'
import { useStore } from '../store'

// done：設定が終わった（App.vue が受け取って閉じる）
const emit = defineEmits(['done'])

const store = useStore()

const PROGRAMS = ['インテリジェント情報工学科', '情報システムデザイン学科', '情報工学専攻']
const TERMS = [
  { value: '4月', description: '春学期と秋学期を登録' },
  { value: '9月', description: '秋学期のみ変更' },
]

// 入力内容（選んでいない項目は null）
const program = ref(null)
const grade = ref(null)
const term = ref(null)

// 学部は1～4年，大学院（情報工学専攻）は1～2年
const grades = computed(() => (program.value === '情報工学専攻' ? [1, 2] : [1, 2, 3, 4]))

// 所属を変えて，選んでいた学年が選べなくなったら選び直してもらう
watch(grades, (options) => {
  if (!options.includes(grade.value)) grade.value = null
})

const canSubmit = computed(
  () => program.value !== null && grade.value !== null && term.value !== null,
)

function submit() {
  if (!canSubmit.value) return
  store.initState(program.value, grade.value, term.value)
  emit('done')
}
</script>

<template>
  <!-- 初回設定が終わるまでアプリを使えないため，外側を押しても閉じない -->
  <div class="px-overlay">
    <form
      class="px-window setup-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="setup-dialog-title"
      @submit.prevent="submit"
    >
      <h2 id="setup-dialog-title" class="px-window__title">はじめに</h2>
      <p class="setup-dialog-lead">所属と，現在の学年・時期を入力してください．</p>

      <label class="px-label" for="setup-dialog-program">所属</label>
      <select id="setup-dialog-program" v-model="program" class="px-select">
        <option :value="null" disabled>選んでください</option>
        <option v-for="p in PROGRAMS" :key="p" :value="p">{{ p }}</option>
      </select>

      <fieldset class="setup-dialog-group">
        <legend class="px-label">現在の学年</legend>
        <div class="setup-dialog-choices">
          <label v-for="g in grades" :key="g" class="setup-dialog-choice">
            <input v-model="grade" type="radio" name="setup-dialog-grade" :value="g" />
            <span class="px-btn px-btn--ghost px-btn--sm">{{ g }}年</span>
          </label>
        </div>
      </fieldset>

      <fieldset class="setup-dialog-group">
        <legend class="px-label">現在の時期</legend>
        <div class="setup-dialog-choices">
          <label
            v-for="t in TERMS"
            :key="t.value"
            class="setup-dialog-choice setup-dialog-choice--wide"
          >
            <input v-model="term" type="radio" name="setup-dialog-term" :value="t.value" />
            <span class="px-btn px-btn--ghost px-btn--sm">
              <span class="setup-dialog-term">
                {{ t.value }}<small>{{ t.description }}</small>
              </span>
            </span>
          </label>
        </div>
      </fieldset>

      <p class="setup-dialog-note">現在の学年と時期は，あとから「次の学期へ」でのみ進めます．</p>

      <div class="setup-dialog-actions">
        <button class="px-btn px-btn--pink" type="submit" :disabled="!canSubmit">はじめる ▶</button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.setup-dialog-lead {
  margin-top: 0;
}

.setup-dialog-group {
  margin: var(--sp-4) 0 0;
  padding: 0;
  border: none;
}

.setup-dialog-choices {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-1);
}

/* ラジオボタン本体は隠して，ボタン風の見た目で選ぶ */
.setup-dialog-choice input {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}
.setup-dialog-choice input:checked + .px-btn {
  --btn-bg: var(--color-primary);
  --btn-shade: var(--color-primary-dark);
  --btn-fg: #fff;
}
.setup-dialog-choice input:focus-visible + .px-btn {
  outline: var(--px) dashed var(--pink);
  outline-offset: calc(var(--px) * 2);
}

.setup-dialog-choice--wide {
  flex: 1;
}
.setup-dialog-choice--wide .px-btn {
  width: calc(100% - var(--px) * 2);
}

.setup-dialog-term {
  display: flex;
  flex-direction: column;
  align-items: center;
  line-height: 1.3;
}
.setup-dialog-term small {
  font-size: var(--fs-xs);
}

.setup-dialog-note {
  margin: var(--sp-3) 0 0;
  font-size: var(--fs-xs);
  color: var(--color-text-sub);
}

.setup-dialog-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: var(--sp-4);
}
</style>
