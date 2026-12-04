<script setup>
import { ref } from 'vue'
import { useStore } from './store'
import Header from './components/Header.vue'
import Timetable from './components/Timetable.vue'
import ChatPanel from './components/ChatPanel.vue'
import SetupDialog from './components/SetupDialog.vue'

const store = useStore()

// 起動時にローカルストレージの保存データを読み戻す（仕様書6章 restoreState）
// 保存データがなければ初回設定画面を表示する
const hasSavedData = store.restoreState()
const showSetup = ref(!hasSavedData)
</script>

<template>
  <div class="app">
    <!-- 各領域の枠・余白・背景は，中の部品が自分で持つ（ここでは配置だけ行う） -->
    <header class="app-header">
      <Header />
    </header>
    <main class="app-main">
      <section class="app-timetable">
        <Timetable />
      </section>
      <section class="app-chat">
        <ChatPanel />
      </section>
    </main>

    <!-- 初回設定画面．設定が終わったら SetupDialog から done を受け取って閉じる -->
    <SetupDialog v-if="showSetup" @done="showSetup = false" />
  </div>
</template>

<style scoped>
.app {
  /* 時間割とチャットの幅の比率（ここだけ変えれば調整できる） */
  --col-timetable: 3fr;
  --col-chat: 2fr;

  display: flex;
  flex-direction: column;
  /* 画面の高さに収める．低すぎる画面では潰さずに，ページをスクロールする */
  height: 100dvh;
  min-height: 600px;
  padding: var(--sp-3);
  gap: var(--sp-3);
}

.app-main {
  flex: 1;
  min-height: 0;
  display: grid;
  /* minmax(0, ...) は，中身が広くても比率が崩れないようにするため */
  grid-template-columns: minmax(0, var(--col-timetable)) minmax(0, var(--col-chat));
  /* 時間割とチャットを，ヘッダーを除いた残りの高さいっぱいにする */
  grid-template-rows: minmax(0, 1fr);
  gap: var(--sp-3);
}

/* 中身が多くても領域を押し広げない（スクロールは中の部品が行う） */
.app-timetable,
.app-chat {
  min-height: 0;
}

/* 狭い画面では縦に積む（時間割 → チャット） */
@media (max-width: 900px) {
  .app {
    height: auto;
    min-height: 100vh;
  }

  .app-main {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: none;
    /* 余った高さが行の間に配られないようにする */
    align-content: start;
  }
}
</style>
