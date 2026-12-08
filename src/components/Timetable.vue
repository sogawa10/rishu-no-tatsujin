<script setup>
import { computed, ref, watch } from 'vue'
import { useStore } from '../store'
import { getTermCourses } from '../logic/timetable.js'
import { getRegisteredCredits } from '../logic/credits.js'
import SlotDialog from './SlotDialog.vue'
import NextTermDialog from './NextTermDialog.vue'

const DAYS = ['月', '火', '水', '木', '金', '土']
const PERIODS = [1, 2, 3, 4, 5, 6, 7]

const store = useStore()

// ---- storeのデータの読み取り ----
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

// getTermCourses：{ コマの科目, 集中・インターネットの科目 }
const termCourses = computed(() =>
  getTermCourses(store.courseData.データベース, termRecords.value, termManual.value),
)
const slotCourses = computed(() => termCourses.value.コマの科目)
const intensiveCourses = computed(() => termCourses.value['集中・インターネットの科目'])

// getRegisteredCredits（学部のみ）：{ 登録単位数, 上限, 残り登録可能単位数, 登録不足 }
const credits = computed(() => {
  if (isGraduate.value) return null
  return getRegisteredCredits(
    store.courseData.データベース,
    store.courseData.設定ファイル,
    yearRecords.value,
    yearManual.value,
    term.value,
  )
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
// 科目区分の表示（例：「選択 A・Ⅰ・1d」「必修」）．値のない区分は省く
function categoryText(course) {
  const rest = [course.科目区分2, course.科目区分3, course.科目区分4].filter(Boolean).join('・')
  return rest ? `${course.科目区分1} ${rest}` : course.科目区分1
}
// マスに入りきらない科目名もあるので，マウスを乗せると全体が見えるようにする
function detailText(course) {
  return `${course.科目名}（${categoryText(course)}，${course.単位}単位）`
}
function courseKey(course) {
  return `${course.科目コード ?? '-'}-${course.クラス ?? '-'}-${course.科目名}`
}

// ---- 操作 ----
// 科目コードはクラスと組で扱う（クラスがある科目は同じ科目コードが複数ある）．
// データベースにない科目は科目コードを持たないので，科目名を渡す（仕様書6章 removeCourse）
function remove(course) {
  const code =
    course.科目コード == null
      ? course.科目名
      : { 科目コード: course.科目コード, クラス: course.クラス ?? null }
  store.removeCourse(term.value, code)
}

// 開いているダイアログ
// 「集中・インターネット」欄から開くときは，SlotDialog の day と period を null にする
const slotTarget = ref(null) // { day, period }
const showNextTerm = ref(false)

function openSlot(day, period) {
  slotTarget.value = { day, period }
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
        登録単位数 {{ credits.登録単位数 }}／{{ credits.上限 }}
        <span v-if="credits.登録不足" class="timetable-warn">
          ※ 最低{{ termMin }}単位に満たない
        </span>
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
          <span class="timetable-course-category">{{ categoryText(cell.course) }}</span>
          <div class="timetable-course-body">
            <span class="timetable-course-name">{{ cell.course.科目名 }}</span>
          </div>
          <span class="timetable-course-meta">
            <span>{{ cell.course.単位 }}単位</span>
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
      <h3 class="timetable-subtitle">集中・<br />インターネット</h3>
      <!-- 欄を押すと科目一覧を開く（キーボードでは「＋」のボタンで開く）．科目が増えたときはこの中だけをスクロールする -->
      <div class="timetable-intensive-box" @click="openSlot(null, null)">
        <div
          v-for="course in intensiveCourses"
          :key="courseKey(course)"
          class="timetable-course timetable-course--inline"
          :data-type="typeOf(course)"
          :title="detailText(course)"
          @click.stop
        >
          <span class="timetable-course-category">{{ categoryText(course) }}</span>
          <span>{{ course.科目名 }}</span>
          <span class="timetable-course-meta">
            <span>{{ course.単位 }}単位</span>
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
        <button
          type="button"
          class="timetable-intensive-add"
          aria-label="集中・インターネットの科目を追加"
        >
          ＋
        </button>
      </div>
    </div>

    <SlotDialog
      v-if="slotTarget"
      :term="term"
      :day="slotTarget.day"
      :period="slotTarget.period"
      @close="slotTarget = null"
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
  min-height: 0;
  margin: 2px;
  padding: 0 2px 1px;
  font-size: var(--fs-sm);
  line-height: 15px;
  background: var(--course-elective-bg);
  box-shadow: var(--pixel-border);
  overflow-wrap: anywhere;
  container-type: size; /* マスの高さで科目区分を折り返すかを決める */
}
.timetable-course[data-type='required'] {
  background: var(--course-required-bg);
}
/* マスの中は，上から科目区分，科目名，単位（と削除ボタン） */
.timetable-course-category {
  overflow: hidden;
  font-size: var(--fs-xs);
  line-height: 12px;
  color: var(--color-text-sub);
  white-space: nowrap;
  text-overflow: ellipsis;
}
/* マスが高ければ，長い科目区分は折り返して全部表示する */
@container (min-height: 54px) {
  .timetable-course-category {
    white-space: normal;
  }
}
/* 科目名は残りの高さに入る行数（1行15px）まで表示し，入りきらないときだけ「…」で省略する */
.timetable-course-body {
  flex: 1;
  min-height: 15px;
  container-type: size;
}
.timetable-course-name {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 1;
  overflow: hidden;
}
@container (min-height: 30px) {
  .timetable-course-name {
    -webkit-line-clamp: 2;
  }
}
@container (min-height: 45px) {
  .timetable-course-name {
    -webkit-line-clamp: 3;
  }
}
@container (min-height: 60px) {
  .timetable-course-name {
    -webkit-line-clamp: 4;
  }
}
@container (min-height: 75px) {
  .timetable-course-name {
    -webkit-line-clamp: 5;
  }
}
@container (min-height: 90px) {
  .timetable-course-name {
    -webkit-line-clamp: 6;
  }
}
@container (min-height: 105px) {
  .timetable-course-name {
    -webkit-line-clamp: 7;
  }
}
@container (min-height: 120px) {
  .timetable-course-name {
    -webkit-line-clamp: 8;
  }
}
@container (min-height: 150px) {
  .timetable-course-name {
    -webkit-line-clamp: 10;
  }
}
@container (min-height: 180px) {
  .timetable-course-name {
    -webkit-line-clamp: 12;
  }
}
.timetable-course-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-1);
  font-size: var(--fs-xs);
}
.timetable-remove {
  flex: none;
  width: 18px;
  height: 15px;
  margin: 0 2px 0 0;
  padding: 0;
  font-size: var(--fs-sm);
  line-height: 13px;
}

.timetable-intensive {
  display: flex;
  align-items: stretch;
  gap: var(--sp-2);
  margin-top: var(--sp-2);
}
.timetable-subtitle {
  align-self: center;
  margin: 0;
  font-size: var(--fs-xs);
  text-align: right;
  color: var(--color-text-sub);
}
/* 空きコマと同じ見た目の欄に，登録した科目を並べる */
.timetable-intensive-box {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2);
  min-width: 0;
  min-height: 48px;
  max-height: 84px;
  overflow-y: auto;
  padding: var(--px);
  border: 2px dashed var(--purple-300);
  cursor: pointer;
}
.timetable-intensive-box:hover,
.timetable-intensive-box:focus-within {
  background: var(--purple-100);
  border-color: var(--purple-500);
}
.timetable-course--inline {
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  column-gap: var(--sp-2);
  margin: 2px;
  padding: 2px var(--sp-1);
  cursor: default;
  container-type: normal;
}
.timetable-intensive-add {
  flex: 1;
  align-self: stretch;
  min-width: 48px;
  padding: 0;
  font-family: inherit;
  font-size: var(--fs-lg);
  color: var(--purple-400);
  background: none;
  border: none;
  cursor: pointer;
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
  .timetable-intensive-box {
    max-height: none;
  }
}
</style>
