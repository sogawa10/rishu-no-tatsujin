// 中身を実装するまでは引数を使わないため，未使用の警告を止めている（全関数を実装したら次の行を消す）
/* oxlint-disable no-unused-vars */
import { defineStore } from 'pinia'

export const useStore = defineStore('main', {
  state: () => ({
    meta: null, // メタ情報（4章）
    records: [], // 履修状況（4章）
    manualCourses: [], // データベースにない科目（4章）
    courseData: null, // loadData の出力（データベース，設定ファイル，課程，配当年次の有無）
    messages: [], // チャットの履歴（送信者と内容）
  }),

  actions: {
    initState(program, grade, term) {},

    restoreState() {
      return false
    },

    sendMessage(text) {},

    registerPastCourses(text) {},

    finishPastCourses() {},

    handleQuestion(text) {},

    addManualCourse(course) {},

    addCourse(term, code) {},

    removeCourse(term, code) {},

    advanceTerm(results) {},
  },
})
