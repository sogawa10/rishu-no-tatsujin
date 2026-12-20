<script setup>
// ヘッダー（仕様書 2章・機能1）
// 所属・現在の学年・現在の時期と，卒業・修了までの不足単位数（見込み）を表示する
import { computed } from 'vue'
import { useStore } from '../store'
import { getShortage } from '../logic/credits.js'

const store = useStore()

// 初回設定の前は meta と courseData が null なので，何も表示しない
const ready = computed(() => store.meta !== null && store.courseData !== null)

// 学部は「卒業」，大学院は「修了」と表示する
const goal = computed(() => (store.courseData.課程 === '大学院' ? '修了' : '卒業'))

// 過去に修得した科目も数えるので，現在の学年に絞らずにすべて渡す（落単は getShortage が除く）
const shortage = computed(
  () =>
    getShortage(
      store.courseData.データベース,
      store.courseData.設定ファイル,
      store.records,
      store.manualCourses,
    )['卒業・修了までの不足単位数'],
)
</script>

<template>
  <dl v-if="ready" class="px-window header">
    <div class="header-item">
      <dt class="header-label">所属</dt>
      <dd class="header-value">{{ store.meta.所属 }}</dd>
    </div>
    <div class="header-item">
      <dt class="header-label">現在の学年</dt>
      <dd class="header-value">{{ store.meta.現在の学年 }}年</dd>
    </div>
    <div class="header-item">
      <dt class="header-label">現在の時期</dt>
      <dd class="header-value">{{ store.meta.現在の時期 }}</dd>
    </div>
    <div class="header-item header-shortage" title="現在の時間割の科目をすべて修得した場合の見込み">
      <dt class="header-label">{{ goal }}までの不足単位数（見込み）</dt>
      <dd class="header-value header-credits">{{ shortage }}単位</dd>
    </div>
  </dl>
</template>

<style scoped>
/* 時間割とチャットの高さを減らさないように，1行に収める．幅が足りないときは折り返す */
.header {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--sp-1) var(--sp-5);
  padding: var(--sp-2) var(--sp-4);
}

.header-item {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: var(--sp-2);
}
.header-label {
  font-size: var(--fs-sm);
  color: var(--color-text-sub);
}
.header-value {
  margin: 0;
}

/* 不足単位数は右端に寄せて目立たせる */
.header-shortage {
  margin-left: auto;
}
.header-credits {
  font-size: var(--fs-lg);
  line-height: 1.4;
}

/* 幅が狭いとき（App.vue が縦積みになる幅）は，折り返した行の左端をそろえる */
@media (max-width: 900px) {
  .header-shortage {
    margin-left: 0;
  }
}
</style>
