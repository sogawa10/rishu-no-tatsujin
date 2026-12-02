import { defineStore } from 'pinia'
import { answerChat, parseCourseList } from '../logic/chat.js'
import { loadData } from '../logic/courseData.js'
import { canAddCourse } from '../logic/timetable.js'

// loadData は { database, config, level, hasCourseYear } を返す。
// parseCourseList は { year, term, found, notFound } を返す。
const storageKey = 'rishu-no-tatsujin'
const subscribedStores = new WeakSet()
const finalYears = new Map([
  ['インテリジェント情報工学科', 4],
  ['情報システムデザイン学科', 4],
  ['情報工学専攻', 2],
])
const courseDays = ['月', '火', '水', '木', '金', '土', '集中', 'インターネット']

function isValidYear(program, year) {
  return Number.isInteger(year) && year >= 1 && year <= finalYears.get(program)
}

function isTerm(term) {
  return term === '春' || term === '秋'
}

function currentTerm(meta) {
  return meta.現在の時期 === '4月' ? '春' : '秋'
}

function isPastTerm(meta, year, term) {
  return (
    isValidYear(meta.所属, year) &&
    isTerm(term) &&
    (year < meta.現在の学年 ||
      (year === meta.現在の学年 && term === '春' && meta.現在の時期 === '9月'))
  )
}

function canEditTerm(meta, year, term) {
  return (
    meta && year === meta.現在の学年 && isTerm(term) && (term === '秋' || meta.現在の時期 === '4月')
  )
}

// クラスの指定がない科目は科目コードの数値だけでも受け付ける。
function courseReference(course) {
  const code = typeof course === 'number' ? course : course?.科目コード
  const group = course?.クラス ?? null
  if (!Number.isInteger(code) || (group !== null && !Number.isInteger(group))) return null
  return { 科目コード: code, クラス: group }
}

function sameCourse(left, right) {
  return left.科目コード === right.科目コード && (left.クラス ?? null) === right.クラス
}

function sameTerm(course, year, term) {
  return course.学年 === year && course.学期 === term
}

function resultKey(course) {
  const reference = courseReference(course)
  if (reference) return `${reference.科目コード}:${reference.クラス ?? ''}`
  return typeof course?.科目名 === 'string' ? `manual:${course.科目名}` : null
}

function pastCoursesPrompt(meta) {
  return (
    `${meta.所属}に所属の${meta.現在の学年}年${currentTerm(meta)}学期ですね．` +
    '過去に修得した科目を，学年・学期ごとに教えてください．' +
    '1行目に学年・学期（例：1年春学期），2行目以降に科目名を書いてください．' +
    'すべて送り終えたら「以上」と送ってください．'
  )
}

function systemMessage(content) {
  return { sender: 'system', content }
}

function isValidMeta(meta) {
  return (
    meta &&
    isValidYear(meta.所属, meta.現在の学年) &&
    ['4月', '9月'].includes(meta.現在の時期) &&
    ['入力中', '完了'].includes(meta.修得済み科目の入力状況)
  )
}

function isStoredCourse(row, program) {
  return (
    row &&
    isValidYear(program, row.学年) &&
    isTerm(row.学期) &&
    ['修得', '落単', '履修中'].includes(row.修得状況)
  )
}

function readStoredState() {
  try {
    const saved = JSON.parse(globalThis.localStorage?.getItem(storageKey) ?? 'null')
    if (!isValidMeta(saved?.meta)) return null

    const { meta, records, manualCourses } = saved
    const program = meta.所属
    if (
      !Array.isArray(records) ||
      !records.every((row) => isStoredCourse(row, program) && courseReference(row)) ||
      !Array.isArray(manualCourses) ||
      !manualCourses.every((row) => isStoredCourse(row, program) && typeof row.科目名 === 'string')
    ) {
      return null
    }
    return { meta, records, manualCourses }
  } catch {
    return null
  }
}

function serializeState({ meta, records, manualCourses }) {
  return JSON.stringify({ meta, records, manualCourses })
}

function subscribeToStorage(store) {
  if (subscribedStores.has(store)) return
  subscribedStores.add(store)

  let previous = serializeState(store)
  store.$subscribe(
    (_, state) => {
      if (!state.meta) return
      const snapshot = serializeState(state)
      if (snapshot === previous) return
      try {
        globalThis.localStorage?.setItem(storageKey, snapshot)
        previous = snapshot
      } catch {
        // 保存できない場合も、ブラウザを開いている間は現在の状態を使用できる。
      }
    },
    { detached: true, flush: 'sync' },
  )
}

function canRegister(store, term, course) {
  const { database, config, level } = store.courseData
  const meta = store.meta
  // 時間割の重複判定には、DBにない科目も必要。
  return (
    canAddCourse(
      database,
      config,
      level,
      store.records,
      meta.現在の学年,
      meta.現在の時期,
      term,
      course,
      store.manualCourses,
    ) === 'できる'
  )
}

export const useStore = defineStore('main', {
  state: () => ({
    meta: null,
    records: [],
    manualCourses: [],
    courseData: null,
    messages: [],
  }),

  actions: {
    initState(program, year, month) {
      const meta = {
        所属: program,
        現在の学年: year,
        現在の時期: month,
        修得済み科目の入力状況: '入力中',
      }
      if (this.meta || !isValidMeta(meta)) return

      const courseData = loadData(program)
      subscribeToStorage(this)
      this.$patch({ meta, courseData, messages: [systemMessage(pastCoursesPrompt(meta))] })
    },

    sendMessage(input) {
      if (!this.meta || typeof input !== 'string' || !input.trim()) return

      this.messages.push({ sender: 'user', content: input })
      if (this.meta.修得済み科目の入力状況 === '完了') {
        this.handleQuestion(input)
      } else if (input.trim() === '以上') {
        this.finishPastCourses()
      } else {
        this.registerPastCourses(input)
      }
    },

    registerPastCourses(input) {
      if (this.meta?.修得済み科目の入力状況 !== '入力中') return

      const { year, term, found, notFound } = parseCourseList(this.courseData.database, input)
      if (!isPastTerm(this.meta, year, term)) {
        this.messages.push(
          systemMessage(
            '1行目に現在より前の学年・学期（例：1年春学期）を書いて送り直してください．',
          ),
        )
        return
      }

      this.$patch((state) => {
        for (const course of found) {
          const reference = courseReference(course)
          if (!reference || state.records.some((row) => sameCourse(row, reference))) continue
          state.records.push({ 学年: year, 学期: term, ...reference, 修得状況: '修得' })
        }

        for (const name of new Set(notFound)) {
          if (state.manualCourses.some((row) => sameTerm(row, year, term) && row.科目名 === name)) {
            continue
          }
          state.messages.push(
            systemMessage({
              type: 'manualCourseForm',
              学年: year,
              学期: term,
              科目名: name,
              修得状況: '修得',
            }),
          )
        }
      })
    },

    finishPastCourses() {
      if (this.meta?.修得済み科目の入力状況 === '入力中') {
        this.meta.修得済み科目の入力状況 = '完了'
      }
    },

    handleQuestion(input) {
      if (!this.courseData) return

      const { database, config, level, hasCourseYear } = this.courseData
      const answer = answerChat(
        database,
        config,
        level,
        hasCourseYear,
        input,
        this.meta,
        this.records,
        this.manualCourses,
      )
      this.messages.push(systemMessage(answer))
    },

    addManualCourse(
      name,
      credits,
      category1,
      category2,
      category3,
      category4,
      year,
      term,
      days,
      periods,
      status,
    ) {
      if (typeof name !== 'string' || !name.trim() || ![1, 2].includes(credits)) return
      if (!['必修', '選択'].includes(category1)) return

      const meta = this.meta
      name = name.trim()
      const past = status === '修得'
      if (past) {
        if (meta?.修得済み科目の入力状況 !== '入力中' || !isPastTerm(meta, year, term)) return
      } else if (
        status !== '履修中' ||
        !canEditTerm(meta, year, term) ||
        !Array.isArray(days) ||
        !days.length ||
        !days.every((day) => courseDays.includes(day))
      ) {
        return
      }

      if (this.manualCourses.some((row) => sameTerm(row, year, term) && row.科目名 === name)) return

      const fixedPeriod = !past && !days.includes('集中') && !days.includes('インターネット')
      if (
        fixedPeriod &&
        (!Array.isArray(periods) ||
          !periods.length ||
          !periods.every((period) => Number.isInteger(period) && period >= 1 && period <= 7))
      ) {
        return
      }

      const course = {
        学年: year,
        学期: term,
        科目名: name,
        単位: credits,
        科目区分1: category1,
        科目区分2: category2 ?? null,
        科目区分3: category3 ?? null,
        科目区分4: category4 ?? null,
        開講曜日: past ? null : [...days],
        開講講時: fixedPeriod ? [...periods] : null,
        修得状況: status,
      }
      if (past || canRegister(this, term, course)) this.manualCourses.push(course)
    },

    addCourse(term, course) {
      const year = this.meta?.現在の学年
      const reference = courseReference(course)
      if (!reference || !canEditTerm(this.meta, year, term)) return
      if (this.records.some((row) => sameTerm(row, year, term) && sameCourse(row, reference)))
        return

      const identifier = reference.クラス === null ? reference.科目コード : reference
      if (canRegister(this, term, identifier)) {
        this.records.push({ 学年: year, 学期: term, ...reference, 修得状況: '履修中' })
      }
    },

    removeCourse(term, course) {
      const year = this.meta?.現在の学年
      if (!canEditTerm(this.meta, year, term)) return

      const reference = courseReference(course)
      const removalList = reference ? this.records : this.manualCourses
      const index = removalList.findIndex(
        (row) =>
          sameTerm(row, year, term) &&
          (reference ? sameCourse(row, reference) : row.科目名 === course),
      )
      if (index !== -1) removalList.splice(index, 1)
    },

    // results は科目コード・クラスまたは科目名と、修得状況の組の配列。
    advanceTerm(results = []) {
      const meta = this.meta
      if (!meta || !Array.isArray(results)) return

      const year = meta.現在の学年
      const term = currentTerm(meta)
      if (term === '秋' && year === finalYears.get(meta.所属)) return

      const courses = [...this.records, ...this.manualCourses].filter(
        (row) => sameTerm(row, year, term) && row.修得状況 === '履修中',
      )
      const grades = new Map()
      for (const result of results) {
        const key = resultKey(result)
        if (!key || grades.has(key) || !['修得', '落単'].includes(result.修得状況)) return
        grades.set(key, result.修得状況)
      }
      if (grades.size !== courses.length || courses.some((row) => !grades.has(resultKey(row))))
        return

      this.$patch(() => {
        for (const row of courses) row.修得状況 = grades.get(resultKey(row))
        meta.現在の学年 = term === '春' ? year : year + 1
        meta.現在の時期 = term === '春' ? '9月' : '4月'
      })
    },

    restoreState() {
      const saved = readStoredState()
      if (!saved) return false

      const courseData = loadData(saved.meta.所属)
      const messages =
        saved.meta.修得済み科目の入力状況 === '入力中'
          ? [systemMessage(pastCoursesPrompt(saved.meta))]
          : []
      this.$patch((state) => {
        Object.assign(state, saved, { courseData, messages })
      })
      subscribeToStorage(this)
      return true
    },
  },
})
