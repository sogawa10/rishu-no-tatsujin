<script setup>
// 修得状況の入力（仕様書 図4・機能1）
// 現在の学期（4月は春学期，9月は秋学期）の科目ごとに修得・落単を選び，store の advanceTerm に渡す
//
// advanceTerm に渡す値（科目ごとの修得／落単．データベースにない科目を含む）
//   [{ 科目コード, クラス, 科目名, 修得状況 }]
//   データベースの科目      ：科目コード・クラスで区別する（科目名は表示用）
//   データベースにない科目  ：科目コードとクラスは null．学年・学期・科目名で区別する（仕様書 4章）
//   修得状況                ：'修得' または '落単'
import { computed, ref } from 'vue'
import { useStore } from '../store'
import { getTermCourses } from '../logic/timetable.js'

// close：閉じる（キャンセルしたときと，次の学期に進んだとき）
const emit = defineEmits(['close'])

const store = useStore()

const grade = computed(() => store.meta.現在の学年)
const isSeptember = computed(() => store.meta.現在の時期 === '9月')
// 現在の学期：4月は春学期，9月は秋学期（仕様書 6章 advanceTerm）
const term = computed(() => (isSeptember.value ? '秋' : '春'))
// 進んだ先：4月は同じ学年の9月，9月は次の学年の4月
const nextText = computed(() =>
  isSeptember.value ? `${grade.value + 1}年 4月` : `${grade.value}年 9月`,
)

// ---- 現在の学期の科目（時間割に表示している「履修中」の科目） ----
const isCurrent = (course) =>
  course.学年 === grade.value && course.学期 === term.value && course.修得状況 === '履修中'

// getTermCourses は週2回以上の科目をコマごとに分けて返すので，1科目1行にまとめる
const courses = computed(() => {
  const { コマの科目, '集中・インターネットの科目': intensive } = getTermCourses(
    store.courseData.データベース,
    store.records.filter(isCurrent),
    store.manualCourses.filter(isCurrent),
  )
  const unique = new Map()
  for (const course of [...コマの科目, ...intensive]) {
    const key = courseKey(course)
    if (!unique.has(key)) unique.set(key, course)
  }
  return [...unique.values()]
})

function courseKey(course) {
  return course.科目コード == null
    ? `manual-${course.科目名}`
    : `${course.科目コード}-${course.クラス ?? '-'}`
}

// クラスがある科目は，同じ科目名を区別できるようにクラスも表示する
function displayName(course) {
  return course.クラス == null ? course.科目名 : `${course.科目名}（クラス${course.クラス}）`
}
// 科目区分の表示は，時間割のマスと同じ形にする（例：「選択 A・Ⅰ・1d」）
function categoryText(course) {
  const rest = [course.科目区分2, course.科目区分3, course.科目区分4].filter(Boolean).join('・')
  return rest ? `${course.科目区分1} ${rest}` : course.科目区分1
}

// ---- 入力内容 ----
// 科目ごとの修得状況（キーは courseKey）．選んでいない科目はない（null）
const results = ref({})
const allSelected = computed(() => courses.value.every((c) => results.value[courseKey(c)]))

function selectAll(status) {
  results.value = Object.fromEntries(courses.value.map((c) => [courseKey(c), status]))
}

function submit() {
  if (!allSelected.value) return
  store.advanceTerm(
    courses.value.map((course) => ({
      科目コード: course.科目コード,
      クラス: course.クラス,
      科目名: course.科目名,
      修得状況: results.value[courseKey(course)],
    })),
  )
  emit('close')
}
</script>

<template>
  <div class="px-overlay" @click.self="emit('close')">
    <form
      class="px-window next-term"
      role="dialog"
      aria-modal="true"
      aria-labelledby="next-term-title"
      @submit.prevent="submit"
    >
      <h2 id="next-term-title" class="px-window__title">{{ grade }}年{{ term }}学期の修得状況</h2>

      <p class="next-term-lead">
        科目ごとに「修得」か「落単」を選んでください．<br />
        入力すると <strong>{{ nextText }}</strong> に進みます．
      </p>

      <!-- 科目が多いときは，この中だけをスクロールする -->
      <div class="next-term-body">
        <p v-if="courses.length === 0" class="next-term-empty">
          この学期に登録した科目はありません．
        </p>
        <template v-else>
          <div class="next-term-bulk">
            <button
              type="button"
              class="px-btn px-btn--sm px-btn--ghost"
              @click="selectAll('修得')"
            >
              すべて修得
            </button>
          </div>

          <ul class="next-term-list">
            <li
              v-for="course in courses"
              :key="courseKey(course)"
              class="next-term-course"
              :data-type="course.科目区分1 === '必修' ? 'required' : 'elective'"
            >
              <div class="next-term-info">
                <div class="next-term-meta">{{ categoryText(course) }}・{{ course.単位 }}単位</div>
                <div>{{ displayName(course) }}</div>
              </div>
              <fieldset class="next-term-choices">
                <legend class="next-term-hidden">{{ displayName(course) }}の修得状況</legend>
                <label v-for="status in ['修得', '落単']" :key="status" class="next-term-choice">
                  <input
                    v-model="results[courseKey(course)]"
                    type="radio"
                    :name="`next-term-${courseKey(course)}`"
                    :value="status"
                  />
                  <span
                    class="px-btn px-btn--sm px-btn--ghost"
                    :class="status === '修得' ? 'next-term-pass' : 'next-term-fail'"
                  >
                    {{ status }}
                  </span>
                </label>
              </fieldset>
            </li>
          </ul>
        </template>
      </div>

      <p class="next-term-note">進んだ後は，この学期に戻ったり時間割を変更したりできません．</p>

      <div class="next-term-footer">
        <button type="button" class="px-btn px-btn--sm px-btn--ghost" @click="emit('close')">
          キャンセル
        </button>
        <button class="px-btn px-btn--sm px-btn--pink" type="submit" :disabled="!allSelected">
          次の学期へ ▶
        </button>
      </div>
    </form>
  </div>
</template>

<style scoped>
/* 画面の高さに収め，見出しと下のボタンは常に見えるようにする */
.next-term {
  display: flex;
  flex-direction: column;
  max-height: calc(100dvh - var(--sp-4) * 2 - var(--px) * 4);
}
.next-term-lead {
  margin-top: 0;
}
.next-term-body {
  min-height: 0;
  overflow-y: auto;
  padding: var(--px); /* 枠線（box-shadow）が切れないようにする */
}
.next-term-empty {
  margin: 0;
}
.next-term-bulk {
  display: flex;
  justify-content: flex-end;
  margin-bottom: var(--sp-3);
}

.next-term-list {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
  margin: 0;
  padding: 0;
  list-style: none;
}

/* 必修・選択の色分けは時間割のマスと同じ */
.next-term-course {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  padding: var(--sp-1) var(--sp-2);
  line-height: 1.4;
  background: var(--course-elective-bg);
  box-shadow: var(--pixel-border);
}
.next-term-course[data-type='required'] {
  background: var(--course-required-bg);
}
.next-term-info {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.next-term-meta {
  font-size: var(--fs-xs);
  color: var(--color-text-sub);
}

.next-term-choices {
  display: flex;
  flex: none;
  gap: var(--sp-1);
  margin: 0;
  padding: 0;
  border: none;
}
.next-term-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

/* ラジオボタン本体は隠して，ボタン風の見た目で選ぶ（SetupDialog と同じ） */
.next-term-choice input {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}
.next-term-choice input:checked + .next-term-pass {
  --btn-bg: var(--mint);
  --btn-shade: var(--mint-dark);
}
.next-term-choice input:checked + .next-term-fail {
  --btn-bg: var(--red);
  --btn-shade: var(--red-dark);
  --btn-fg: #fff;
}
.next-term-choice input:focus-visible + .px-btn {
  outline: var(--px) dashed var(--pink);
  outline-offset: calc(var(--px) * 2);
}

.next-term-note {
  margin: var(--sp-3) 0 0;
  font-size: var(--fs-xs);
  color: var(--color-text-sub);
}
.next-term-footer {
  display: flex;
  justify-content: flex-end;
  gap: var(--sp-2);
  margin-top: var(--sp-3);
}
</style>
