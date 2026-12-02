<script setup>
import { ref } from 'vue'
import { useStore } from './store'
import Header from './components/Header.vue'
import Timetable from './components/Timetable.vue'
import ChatPanel from './components/ChatPanel.vue'
import SetupDialog from './components/SetupDialog.vue'

const store = useStore()

// 初回設定画面を表示するか（保存データがないときだけ true）
const showSetup = ref(false)

// 起動時にローカルストレージの保存データを読み戻す（仕様書6章 restoreState）
// TODO(store完成後): この if/else をやめて，下の2行だけにする
//   const hasSavedData = store.restoreState()
//   showSetup.value = !hasSavedData
if (typeof store.restoreState === 'function') {
  const hasSavedData = store.restoreState()
  showSetup.value = !hasSavedData
} else {
  // restoreState が未実装なだけで，「保存データなし」ではない．
  // そのため初回設定画面は出さない（出すと，保存データがある人にも毎回出てしまう）．
  console.warn('[App] store.restoreState が未実装のため，保存データの読み込みを行っていません')
}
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
  min-height: 100vh;
  padding: var(--sp-3);
  gap: var(--sp-3);
}

.app-main {
  flex: 1;
  display: grid;
  /* minmax(0, ...) は，中身が広くても比率が崩れないようにするため */
  grid-template-columns: minmax(0, var(--col-timetable)) minmax(0, var(--col-chat));
  gap: var(--sp-3);
  align-items: start;
  /* 縦積みのとき，余った高さが行の間に配られないようにする */
  align-content: start;
}

/* 狭い画面では縦に積む（時間割 → チャット） */
@media (max-width: 900px) {
  .app-main {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
