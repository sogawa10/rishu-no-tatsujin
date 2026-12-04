<script setup>
import { computed, ref, watch } from 'vue'
import { useStore } from '../store'
import { getTermCourses } from '../logic/timetable.js'
import { getRegisteredCredits } from '../logic/credits.js'
import SlotDialog from './SlotDialog.vue'
import ManualCourseForm from './ManualCourseForm.vue'
import NextTermDialog from './NextTermDialog.vue'

const DAYS = ['月', '火', '水', '木', '金', '土']
const PERIODS = [1, 2, 3, 4, 5, 6, 7]
const INTENSIVE_KINDS = ['集中', 'インターネット']

const store = useStore()

// ---- storeのデータの読み取り（キー名はここだけに書く） ----
// meta：所属，現在の学年，現在の時期（4章）／courseData：loadDataの出力（6章）
const ready = computed(() => store.meta !== null && store.courseData !== null)
const grade = computed(() => store.meta.現在の学年)
// isSeptember は下の watch がすぐに読むので，初回設定の前（meta が null）でも読めるようにする
const isSeptember = computed(() => store.meta?.現在の時期 === '9月')
const isGraduate = computed(() => store.courseData.課程 === '大学院')
const termMin = computed(() => store.courseData.設定ファイル.term_credit_min)

// 「次の学期へ」は，最終学年（学部4年，大学院2年）の9月は押せない
const lastGrade = computed(() => (isGraduate.value ? 2 : 4))
const canAdvance = computed(() => !(isSeptember.value && grade.value === lastGrade.value))

// ---- 学期のタブ ----
// 4月は春学期，9月は秋学期を最初に表示する．9月は春学期のタブを押せない
const term = ref('春')
watch(isSeptember, (value) => (term.value = value ? '秋' : '春'), { immediate: true })

// ---- 現在の学年の時間割（履修状況とデータベースにない科目） ----
const yearRecords = computed(() => store.records.filter((r) => r.学年 === grade.value))
const yearManual = computed(() => store.manualCourses.filter((m) => m.学年 === grade.value))
const termRecords = computed(() => yearRecords.value.filter((r) => r.学期 === term.value))
const termManual = computed(() => yearManual.value.filter((m) => m.学期 === term.value))

// getTermCourses：[曜日・講時のある科目の一覧, 集中・インターネットの科目の一覧]
const termCourses = computed(() =>
  getTermCourses(store.courseData.データベース, termRecords.value, termManual.value),
)
const slotCourses = computed(() => termCourses.value[0])
const intensiveCourses = computed(() => termCourses.value[1])

// getRegisteredCredits（学部のみ）：[登録単位数, 上限, 残り登録可能単位数, 登録不足]
const credits = computed(() => {
  if (isGraduate.value) return null
  const [registered, cap, , short] = getRegisteredCredits(
    store.courseData.データベース,
    store.courseData.設定ファイル,
    yearRecords.value,
    yearManual.value,
    term.value,
  )
  return { registered, cap, short }
})

// ---- マスの配置 ----
// 連続する講時をひとまとめにする（[4, 5] → [[4, 5]]）
function toRuns(periods) {
  const runs = []
  for (const p of [...periods].sort((a, b) => a - b)) {
    const last = runs[runs.length - 1]
    if (last && last[last.length - 1] === p - 1) last.push(p)
    else runs.push([p])
  }
  return runs
}

// 科目ごと・曜日ごとのマス（連続する講時は1マスにまとめる）
const courseCells = computed(() =>
  slotCourses.value.flatMap((course) =>
    course.開講曜日.flatMap((day) =>
      toRuns(course.開講講時).map((run) => ({
        course,
        day,
        start: run[0],
        span: run.length,
      })),
    ),
  ),
)

// 空きコマ（科目が入っていないマス）
const emptyCells = computed(() => {
  const used = new Set()
  for (const c of courseCells.value) {
    for (let i = 0; i < c.span; i++) used.add(`${c.day}-${c.start + i}`)
  }
  return DAYS.flatMap((day) =>
    PERIODS.filter((p) => !used.has(`${day}-${p}`)).map((p) => ({ day, period: p })),
  )
})

function gridPlace(day, start, span = 1) {
  return { gridColumn: DAYS.indexOf(day) + 2, gridRow: `${start + 1} / span ${span}` }
}

// 必修・選択の色分けは科目区分1で決める
function typeOf(course) {
  return course.科目区分1 === '必修' ? 'required' : 'elective'
}
function badgeClass(course) {
  return typeOf(course) === 'required' ? 'px-badge--required' : 'px-badge--elective'
}
// マスに入りきらない科目名もあるので，マウスを乗せると全体が見えるようにする
function detailText(course) {
  const categories = [course.科目区分1, course.科目区分2, course.科目区分3, course.科目区分4]
    .filter(Boolean)
    .join('・')
  return `${course.科目名}（${categories}，${course.単位}単位）`
}
function intensiveOf(kind) {
  return intensiveCourses.value.filter((c) => c.開講曜日.includes(kind))
}
function courseKey(course) {
  return `${course.科目コード ?? '-'}-${course.クラス ?? '-'}-${course.科目名}`
}

// ---- 操作 ----
// 科目コードはクラスと組で扱う（クラスがある科目は同じ科目コードが複数ある）．
// データベースにない科目は科目コードを持たないので，科目名を渡す（仕様書6章 removeCourse）
function remove(course) {
  const code =
    course.科目コード === undefined
      ? course.科目名
      : { 科目コード: course.科目コード, クラス: course.クラス ?? null }
  store.removeCourse(term.value, code)
}

// 開いているダイアログ（SlotDialog / ManualCourseForm は選んだコマの情報を受け取る）
const slotTarget = ref(null) // { day, period }（集中・インターネットの場合 period は null）
const manualTarget = ref(null) // { day, period }（集中・インターネット欄から開くとき day は null）
const showNextTerm = ref(false)

function openSlot(day, period = null) {
  slotTarget.value = { day, period }
}
function openManual() {
  manualTarget.value = { day: null, period: null }
}
</script>

<template>
  <section v-if="ready" class="timetable px-window">
    <h2 class="px-window__title">時間割</h2>

    <div class="timetable-bar">
      <div class="timetable-tabs">
        <button
          v-for="t in ['春', '秋']"
          :key="t"
          type="button"
          class="px-btn px-btn--sm"
          :class="{ 'px-btn--ghost': term !== t }"
          :aria-pressed="term === t"
          :disabled="t === '春' && isSeptember"
          @click="term = t"
        >
          {{ t }}学期
        </button>
      </div>

      <p v-if="credits" class="timetable-credits">
        登録単位数 {{ credits.registered }}／{{ credits.cap }}
        <span v-if="credits.short" class="timetable-warn"> ※ 最低{{ termMin }}単位に満たない </span>
      </p>

      <button
        type="button"
        class="px-btn px-btn--sm px-btn--pink timetable-next"
        :disabled="!canAdvance"
        @click="showNextTerm = true"
      >
        次の学期へ
      </button>
    </div>

    <!-- 画面が低くて7講時が入りきらないときは，この中だけをスクロールする -->
    <div class="timetable-scroll">
      <div class="timetable-grid">
        <div class="timetable-head" style="grid-column: 1; grid-row: 1"></div>
        <div
          v-for="(day, i) in DAYS"
          :key="day"
          class="timetable-head"
          :style="{ gridColumn: i + 2, gridRow: 1 }"
        >
          {{ day }}
        </div>
        <div
          v-for="p in PERIODS"
          :key="p"
          class="timetable-head"
          :style="{ gridColumn: 1, gridRow: p + 1 }"
        >
          {{ p }}
        </div>

        <button
          v-for="cell in emptyCells"
          :key="`${cell.day}-${cell.period}`"
          type="button"
          class="timetable-empty"
          :style="gridPlace(cell.day, cell.period)"
          :aria-label="`${cell.day}曜${cell.period}限の科目を追加`"
          @click="openSlot(cell.day, cell.period)"
        >
          ＋
        </button>

        <div
          v-for="cell in courseCells"
          :key="`${courseKey(cell.course)}-${cell.day}-${cell.start}`"
          class="timetable-course"
          :data-type="typeOf(cell.course)"
          :style="gridPlace(cell.day, cell.start, cell.span)"
          :title="detailText(cell.course)"
        >
          <span class="timetable-course-name">{{ cell.course.科目名 }}</span>
          <span class="timetable-course-meta">
            <span class="px-badge" :class="badgeClass(cell.course)">
              {{ cell.course.科目区分1 }} {{ cell.course.単位 }}単位
            </span>
            <button
              type="button"
              class="px-btn px-btn--ghost timetable-remove"
              :aria-label="`${cell.course.科目名}を削除`"
              @click="remove(cell.course)"
            >
              ×
            </button>
          </span>
        </div>
      </div>
    </div>

    <div class="timetable-intensive">
      <div class="timetable-intensive-head">
        <h3 class="timetable-subtitle">集中・インターネット</h3>
        <button type="button" class="px-btn px-btn--sm px-btn--ghost" @click="openManual">
          データベースにない科目を登録
        </button>
      </div>
      <!-- 科目が増えたときは，この中だけをスクロールする -->
      <div class="timetable-intensive-list">
        <div v-for="kind in INTENSIVE_KINDS" :key="kind" class="timetable-intensive-row">
          <span class="px-badge">{{ kind }}</span>
          <button
            type="button"
            class="px-btn px-btn--sm px-btn--mint"
            :aria-label="`${kind}の科目を追加`"
            @click="openSlot(kind)"
          >
            ＋ 追加
          </button>
          <div
            v-for="course in intensiveOf(kind)"
            :key="courseKey(course)"
            class="timetable-course timetable-course--inline"
            :data-type="typeOf(course)"
            :title="detailText(course)"
          >
            <span>{{ course.科目名 }}</span>
            <span class="timetable-course-meta">
              <span class="px-badge" :class="badgeClass(course)">
                {{ course.科目区分1 }} {{ course.単位 }}単位
              </span>
              <button
                type="button"
                class="px-btn px-btn--ghost timetable-remove"
                :aria-label="`${course.科目名}を削除`"
                @click="remove(course)"
              >
                ×
              </button>
            </span>
          </div>
        </div>
      </div>
    </div>

    <SlotDialog
      v-if="slotTarget"
      :term="term"
      :day="slotTarget.day"
      :period="slotTarget.period"
      @close="slotTarget = null"
    />
    <ManualCourseForm
      v-if="manualTarget"
      :term="term"
      :day="manualTarget.day"
      :period="manualTarget.period"
      @close="manualTarget = null"
    />
    <NextTermDialog v-if="showNextTerm" @close="showNextTerm = false" />
  </section>
</template>

<style scoped>
/* 親の高さに合わせ，時間割のマスで残りの高さを使う（親の高さが決まっていなければ中身の高さになる） */
.timetable {
  display: flex;
  flex-direction: column;
  height: calc(100% - var(--px) * 2);
  padding-bottom: var(--sp-3);
}
.timetable > .px-window__title {
  margin-bottom: var(--sp-2);
  padding-block: var(--sp-1);
}

.timetable-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2);
  margin-bottom: var(--sp-1);
}

.timetable-credits {
  margin: 0;
  font-size: var(--fs-sm);
}

.timetable-warn {
  color: var(--red-dark);
}

.timetable-next {
  margin-left: auto;
}

.timetable-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: var(--px); /* マスの枠線（box-shadow）が切れないようにする */
}

/* 時間割：左端に講時，上端に曜日．各マスは grid-column / grid-row で置く
   7講時は残りの高さを均等に分ける．科目の有無で行の高さは変わらない（最低50px） */
.timetable-grid {
  display: grid;
  grid-template-columns: 2.5em repeat(6, minmax(0, 1fr));
  grid-template-rows: 22px repeat(7, minmax(50px, 1fr));
  gap: var(--sp-1);
  height: 100%;
}

.timetable-head {
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--color-surface-alt);
  font-size: var(--fs-sm);
}

/* 空きコマ：薄い点線の枠．押すと科目一覧が開く */
.timetable-empty {
  padding: 0;
  font-family: inherit;
  font-size: var(--fs-lg);
  color: var(--purple-400);
  background: var(--color-surface);
  border: 2px dashed var(--purple-300);
  cursor: pointer;
}
.timetable-empty:hover,
.timetable-empty:focus-visible {
  color: var(--color-text);
  background: var(--purple-100);
  border-color: var(--purple-500);
}

/* 登録済みのマス：必修・選択で背景色を変える */
.timetable-course {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-height: 0;
  margin: 2px;
  padding: 2px var(--sp-1);
  font-size: var(--fs-sm);
  line-height: 1.2;
  background: var(--course-elective-bg);
  box-shadow: var(--pixel-border);
  overflow-wrap: anywhere;
  container-type: size; /* 下の @container で，マスの高さに応じて科目名の行数を変える */
}
.timetable-course[data-type='required'] {
  background: var(--course-required-bg);
}
/* 科目名は入る行数まで表示し，入りきらないときだけ「…」で省略する
   （必要な高さ：1行約17px × 行数 + 下のバッジの段20px） */
.timetable-course-name {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 1;
  overflow: hidden;
}
@container (min-height: 54px) {
  .timetable-course-name {
    -webkit-line-clamp: 2;
  }
}
@container (min-height: 71px) {
  .timetable-course-name {
    -webkit-line-clamp: 3;
  }
}
@container (min-height: 88px) {
  .timetable-course-name {
    -webkit-line-clamp: 4;
  }
}
@container (min-height: 104px) {
  .timetable-course-name {
    -webkit-line-clamp: 5;
  }
}
@container (min-height: 121px) {
  .timetable-course-name {
    -webkit-line-clamp: 6;
  }
}
@container (min-height: 138px) {
  .timetable-course-name {
    -webkit-line-clamp: 7;
  }
}
@container (min-height: 155px) {
  .timetable-course-name {
    -webkit-line-clamp: 8;
  }
}
@container (min-height: 188px) {
  .timetable-course-name {
    -webkit-line-clamp: 10;
  }
}
@container (min-height: 222px) {
  .timetable-course-name {
    -webkit-line-clamp: 12;
  }
}
.timetable-course-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-1);
}
.timetable-course-meta .px-badge {
  margin: 2px;
  padding: 0 2px;
  line-height: 16px;
  white-space: nowrap;
}
.timetable-remove {
  flex: none;
  width: 20px;
  height: 20px;
  margin: 0 2px 0 0;
  padding: 0;
  font-size: var(--fs-sm);
}

.timetable-intensive {
  margin-top: var(--sp-2);
}
.timetable-intensive-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-2);
}
.timetable-subtitle {
  margin: 0;
  font-size: var(--fs-md);
  color: var(--color-text-sub);
}
.timetable-intensive-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: start;
  gap: var(--sp-2);
  max-height: 76px;
  overflow-y: auto;
  padding: var(--px);
}
.timetable-intensive-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-1);
}
.timetable-course--inline {
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-1);
  container-type: normal;
}

/* 幅が狭いとき（App.vue が縦積みになる幅）は，高さを固定せずページ全体でスクロールする */
@media (max-width: 900px) {
  .timetable {
    height: auto;
  }
  .timetable-grid {
    grid-template-rows: 22px repeat(7, 72px);
    height: auto;
  }
  .timetable-intensive-list {
    grid-template-columns: minmax(0, 1fr);
    max-height: none;
  }
}
</style>
