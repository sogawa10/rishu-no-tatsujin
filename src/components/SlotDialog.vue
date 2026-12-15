<script setup>
import { computed, ref } from 'vue'
import { useStore } from '../store'
import { getSlotCourses } from '../logic/timetable.js'
import ManualCourseForm from './ManualCourseForm.vue'

// day と period が両方 null のときは，「集中・インターネット」欄から開いた
const props = defineProps({
  term: { type: String, required: true }, // '春' または '秋'
  day: { type: String, default: null }, // '月'～'土'
  period: { type: Number, default: null }, // 1～7
})
const emit = defineEmits(['close'])

const store = useStore()

const title = computed(() =>
  props.day === null ? '集中・インターネット' : `${props.day}曜${props.period}講時`,
)

// 開講される科目の検索，修得済み科目・配当年次が現在の学年より上の科目の除外，ラベルの判定は getSlotCourses が行う
// （集中・インターネット欄の場合は，day と period が null のまま渡す）
const courses = computed(() =>
  getSlotCourses(
    store.courseData.データベース,
    store.courseData.設定ファイル,
    store.courseData.課程,
    props.term,
    props.day,
    props.period,
    store.records,
    store.courseData.配当年次の有無,
    store.meta.現在の学年,
  ),
)

const LABEL_CLASSES = {
  おすすめ: 'px-badge--recommend',
  高難易度: 'px-badge--difficult',
  データ不足: 'px-badge--nodata',
}

// 科目区分の表示は，時間割のマスと同じ形にする（例：「選択 A・Ⅰ・1d」）
function categoryText(course) {
  const rest = [course.科目区分2, course.科目区分3, course.科目区分4].filter(Boolean).join('・')
  return rest ? `${course.科目区分1} ${rest}` : course.科目区分1
}

// クラスがある科目は，同じ科目名を区別できるようにクラスも表示する
function displayName(course) {
  return course.クラス == null ? course.科目名 : `${course.科目名}（クラス${course.クラス}）`
}

// 登録できなかったときに表示する文
const error = ref(null)

// 登録できるかどうかは addCourse が確かめ，結果（「できる」「上限超過」など）を返す．
// 「できる」以外のときは，閉じずに理由を表示する
function add(course) {
  const result = store.addCourse(props.term, {
    科目コード: course.科目コード,
    クラス: course.クラス,
  })
  if (result === 'できる') emit('close')
  else error.value = `${displayName(course)}は登録できません：${result}`
}

// データベースにない科目の入力欄を表示しているか
const showManual = ref(false)

function openManual() {
  error.value = null
  showManual.value = true
}
</script>

<template>
  <div class="px-overlay" @click.self="emit('close')">
    <div class="px-window slot-dialog" role="dialog" aria-modal="true" :aria-label="title">
      <h2 class="px-window__title">{{ title }}（{{ term }}学期）</h2>

      <!-- 科目が多いときは，この中だけをスクロールする -->
      <div class="slot-dialog-body">
        <ManualCourseForm
          v-if="showManual"
          :term="term"
          :day="day"
          :period="period"
          @close="showManual = false"
          @done="emit('close')"
        />
        <p v-else-if="courses.length === 0" class="slot-dialog-empty">
          登録できる科目はありません．
        </p>
        <ul v-else class="slot-dialog-list">
          <li
            v-for="course in courses"
            :key="`${course.科目コード}-${course.クラス}`"
            class="slot-course"
            :data-type="course.科目区分1 === '必修' ? 'required' : 'elective'"
          >
            <div class="slot-course-info">
              <div class="slot-course-category">{{ categoryText(course) }}</div>
              <div>{{ displayName(course) }}</div>
              <div class="slot-course-meta">
                <span>{{ course.単位 }}単位</span>
                <span
                  v-if="LABEL_CLASSES[course.ラベル]"
                  class="px-badge"
                  :class="LABEL_CLASSES[course.ラベル]"
                >
                  {{ course.ラベル }}
                </span>
              </div>
            </div>
            <button
              type="button"
              class="px-btn px-btn--sm px-btn--mint slot-course-add"
              :aria-label="`${displayName(course)}を登録`"
              @click="add(course)"
            >
              登録
            </button>
          </li>
        </ul>
      </div>

      <!-- 一覧をスクロールしていても見えるように，下のボタンの上に表示する -->
      <p v-if="error" class="slot-dialog-error" role="alert">{{ error }}</p>

      <div class="slot-dialog-footer">
        <button
          v-if="!showManual"
          type="button"
          class="px-btn px-btn--sm px-btn--ghost"
          @click="openManual"
        >
          データベースにない科目を登録
        </button>
        <button type="button" class="px-btn px-btn--sm slot-dialog-close" @click="emit('close')">
          閉じる
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 画面の高さに収め，見出しと下のボタンは常に見えるようにする */
.slot-dialog {
  display: flex;
  flex-direction: column;
  max-height: calc(100dvh - var(--sp-4) * 2 - var(--px) * 4);
}
.slot-dialog-body {
  min-height: 0;
  overflow-y: auto;
  padding: var(--px); /* 枠線（box-shadow）が切れないようにする */
}
.slot-dialog-empty {
  margin: 0;
}
.slot-dialog-list {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
  margin: 0;
  padding: 0;
  list-style: none;
}

/* 必修・選択の色分けは時間割のマスと同じ */
.slot-course {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  padding: var(--sp-1) var(--sp-2);
  line-height: 1.4;
  background: var(--course-elective-bg);
  box-shadow: var(--pixel-border);
}
.slot-course[data-type='required'] {
  background: var(--course-required-bg);
}
.slot-course-info {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.slot-course-category,
.slot-course-meta {
  font-size: var(--fs-xs);
  color: var(--color-text-sub);
}
.slot-course-meta {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
}
.slot-course-add {
  flex: none;
}

.slot-dialog-error {
  margin: var(--sp-3) 0 0;
  font-size: var(--fs-sm);
  color: var(--red-dark);
}
.slot-dialog-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2);
  margin-top: var(--sp-3);
}
.slot-dialog-close {
  margin-left: auto;
}
</style>
