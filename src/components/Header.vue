<script setup>
// ヘッダー（仕様書 図1・機能1）
import { computed } from 'vue'
import { useStore } from '../store'
import { getShortage } from '../logic/credits.js'

const store = useStore()

// 初回設定が終わっているか
const ready = computed(() => store.meta !== null && store.courseData !== null)

const goal = computed(() => (store.courseData.課程 === '大学院' ? '修了' : '卒業'))

// 卒業・修了までの不足単位数（見込み）
const shortage = computed(
  () =>
    getShortage(
      store.courseData.データベース,
      store.courseData.設定ファイル,
      store.records,
      store.manualCourses,
    )['卒業・修了までの不足単位数'],
)

// ロゴのドット絵（1文字が1ドット，. は透明）
const LOGO = [
  '.......KK.......',
  '.....KKPPKK.....',
  '...KKPPPPPPKK...',
  '.KKPPPPPPPPPPKK.',
  'KPPPPPPPPPPPPPPK',
  '.KKPPPPPPPPPPKKY',
  '...KKPPPPPPKK..Y',
  '...KDKKKKKKDK..Y',
  '..KSSSSSSSSSSK.Y',
  '..KSSKSSSSKSSKYY',
  '..KSSKSSSSKSSK..',
  '..KSCSSKKSSCSK..',
  '..KSSSSSSSSSSK..',
  '...KKSSSSSSKK...',
  '.....KKKKKK.....',
]
const logoDots = LOGO.flatMap((row, y) =>
  [...row].flatMap((color, x) => (color === '.' ? [] : [{ x, y, color }])),
)
</script>

<template>
  <div v-if="ready" class="header">
    <div class="header-brand">
      <svg class="header-logo" viewBox="0 0 16 15" shape-rendering="crispEdges" aria-hidden="true">
        <rect
          v-for="dot in logoDots"
          :key="`${dot.x}-${dot.y}`"
          :class="`header-dot--${dot.color}`"
          :x="dot.x"
          :y="dot.y"
          width="1"
          height="1"
        />
      </svg>
      <div>
        <h1 class="header-title">履修の達人</h1>
        <p class="header-subtitle">COURSE PLANNER</p>
      </div>
    </div>

    <!-- 星の飾り -->
    <svg class="header-stars" shape-rendering="crispEdges" aria-hidden="true">
      <defs>
        <pattern id="header-stars" width="176" height="60" patternUnits="userSpaceOnUse">
          <path class="header-star--yellow" d="M20 12h4v4h4v4h-4v4h-4v-4h-4v-4h4z" />
          <path class="header-star--pink" d="M76 36h4v4h4v4h-4v4h-4v-4h-4v-4h4z" />
          <path class="header-star--mint" d="M132 16h4v4h4v4h-4v4h-4v-4h-4v-4h4z" />
          <path
            class="header-star--dot"
            d="M44 44h4v4h-4zM60 12h4v4h-4zM104 8h4v4h-4zM108 48h4v4h-4zM156 40h4v4h-4z"
          />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#header-stars)" />
    </svg>

    <p class="header-meta">
      <span>{{ store.meta.所属 }}</span>
      <span>{{ store.meta.現在の学年 }}年 {{ store.meta.現在の時期 }} 時点</span>
    </p>

    <!-- 不足単位数（マウスを乗せると説明を表示） -->
    <div class="header-shortage" tabindex="0" aria-describedby="header-note">
      {{ goal }}まであと <strong class="header-credits">{{ shortage }}</strong> 単位（見込み）
      <span id="header-note" class="header-note" role="tooltip">
        現在の時間割の科目をすべて修得した場合の見込みです．
      </span>
    </div>
  </div>
</template>

<style scoped>
.header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2) var(--sp-5);
  padding: var(--sp-1) var(--sp-4);
  background: var(--color-surface);
  border-bottom: var(--px) solid var(--purple-300);
}

/* ロゴ */
.header-brand {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
}
.header-logo {
  flex: none;
  width: calc(var(--px) * 16);
  height: calc(var(--px) * 15);
}
.header-dot--K {
  fill: var(--color-outline);
}
.header-dot--P {
  fill: var(--purple-300);
}
.header-dot--D {
  fill: var(--purple-600);
}
.header-dot--Y {
  fill: var(--yellow);
}
.header-dot--S {
  fill: var(--course-required-bg);
}
.header-dot--C {
  fill: var(--pink);
}
.header-title {
  margin: 0;
  font-size: calc(var(--fs-md) * 2);
  line-height: 1.2;
  letter-spacing: 2px;
  color: var(--purple-600);
  white-space: nowrap;
  text-shadow: 2px 2px 0 var(--purple-200);
}
.header-subtitle {
  margin: 0;
  font-size: var(--fs-xs);
  line-height: 1.3;
  letter-spacing: 4px;
  color: var(--purple-500);
}

/* 星の飾り */
.header-stars {
  flex: 1;
  width: 0;
  min-width: 0;
  height: calc(var(--px) * 15);
}
.header-star--yellow {
  fill: var(--yellow);
}
.header-star--pink {
  fill: var(--pink);
}
.header-star--mint {
  fill: var(--mint);
}
.header-star--dot {
  fill: var(--purple-200);
}

/* 所属・学年・時期と不足単位数 */
.header-meta {
  display: flex;
  flex-wrap: wrap;
  column-gap: var(--sp-5);
  margin: 0;
}
.header-shortage {
  position: relative;
  padding: var(--sp-1) var(--sp-3);
  font-size: var(--fs-sm);
  line-height: 1.2;
  background: var(--purple-100);
  cursor: help;
}
.header-shortage:focus-visible {
  outline: var(--px) dashed var(--pink);
  outline-offset: var(--px);
}
.header-credits {
  font-size: var(--fs-xl);
  line-height: 1.1;
  color: var(--red-dark);
}

/* 不足単位数の説明 */
.header-note {
  position: absolute;
  top: calc(100% + var(--sp-2));
  right: 0;
  z-index: 10;
  display: none;
  width: max-content;
  max-width: calc(100vw - var(--sp-6) * 2);
  padding: var(--sp-1) var(--sp-3);
  line-height: 1.6;
  background: var(--color-surface);
  box-shadow: var(--pixel-border);
}
.header-shortage:hover .header-note,
.header-shortage:focus-visible .header-note {
  display: block;
}

/* 狭い画面 */
@media (max-width: 900px) {
  .header-stars {
    flex-basis: calc(100% - 300px);
  }
  .header-note {
    right: auto;
    left: 0;
  }
}
</style>
