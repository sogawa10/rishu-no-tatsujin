import { defineStore } from 'pinia'
import {
  answerChat,
  getCourseListCandidates,
  getQuestionExamples,
  parseCourseList,
} from '../logic/chat.js'
import {
  getCourseContent,
  getDisplayName,
  isSameCourse,
  loadData,
  toCodeObject,
} from '../logic/courseData.js'
import { getRequiredCourses } from '../logic/planner.js'
import { canAddCourse, PERIODS, WEEKDAYS } from '../logic/timetable.js'

const storageKey = 'rishu-no-tatsujin'
const subscribedStores = new WeakSet()
const finalYears = new Map([
  ['インテリジェント情報工学科', 4],
  ['情報システムデザイン学科', 4],
  ['情報工学専攻', 2],
])
const courseDays = [...WEEKDAYS, '集中', 'インターネット']
const planRegistrationRequest =
  /^(?:(?:この|その)?(?:時間割)?案(?:で|を)|これで)?(?:時間割に)?登録(?:して(?:ください|くれる)?|を?お願いします|する)?[。．.!！?？]*$/u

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

function courseReference(course) {
  const reference = toCodeObject(course)
  const { 科目コード, クラス } = reference
  if (!Number.isInteger(科目コード) || (クラス !== null && !Number.isInteger(クラス))) return null
  return reference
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
    '過去に修得した科目を，学年ごと（または学年・学期ごと）に教えてください．' +
    '1行目に学年（例：1年）または学年・学期（例：1年春学期），' +
    '2行目以降に科目名を1行に1つずつ書いてください．' +
    'すべて送り終えたら「以上」と送ってください．'
  )
}

// 過去の科目を登録した件数を伝える文．term が null（学年のみの入力）の場合は，学期ごとの件数を書く
function pastCoursesResult(year, term, counts) {
  const total = counts.春 + counts.秋
  if (term) {
    return (
      `${year}年${term}学期の科目を${total}件登録しました．` +
      '続けて次の学期を送るか，すべて送り終えたら「以上」と送ってください．'
    )
  }
  const details = ['春', '秋'].filter((t) => counts[t] > 0).map((t) => `${t}学期${counts[t]}件`)
  return (
    `${year}年の科目を${total}件登録しました（${details.join('，')}）．` +
    '続けて次の学年を送るか，すべて送り終えたら「以上」と送ってください．'
  )
}

function systemMessage(文, 表 = [], 入力欄 = null, 時間割案 = null) {
  return { 送信者: 'システム', 内容: { 文, 表, 入力欄, 時間割案 } }
}

function isTimetablePlan(plan) {
  const additions = plan?.追加する科目の一覧
  const removals = plan?.外す科目の一覧
  return (
    Array.isArray(additions) &&
    additions.every((course) => isTerm(course?.学期) && courseReference(course)) &&
    Array.isArray(removals) &&
    removals.every(
      (course) =>
        isTerm(course?.学期) && (courseReference(course) || typeof course.科目名 === 'string'),
    )
  )
}

function isDatedTimetablePlan(plan) {
  return (
    Number.isInteger(plan?.学年) &&
    plan.学年 >= 1 &&
    ['4月', '9月'].includes(plan.時期) &&
    isTimetablePlan(plan)
  )
}

function restoreMessages(messages) {
  if (!Array.isArray(messages)) return []
  return messages
    .filter(
      (message) =>
        ['システム', 'ユーザー'].includes(message?.送信者) &&
        message.内容 &&
        (typeof message.内容.文 === 'string' || message.内容.文 === null),
    )
    .map(({ 送信者, 内容: { 文, 表, 入力欄, 時間割案 } }) => ({
      送信者,
      内容: {
        文,
        表: Array.isArray(表) ? 表 : [],
        入力欄: 入力欄 ?? null,
        時間割案: isDatedTimetablePlan(時間割案) ? 時間割案 : null,
      },
    }))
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

function isManualCourseDetails(course) {
  return (
    typeof course?.科目名 === 'string' &&
    Boolean(course.科目名.trim()) &&
    [1, 2].includes(course.単位) &&
    ['必修', '選択'].includes(course.科目区分1) &&
    [course.科目区分2, course.科目区分3, course.科目区分4].every(
      (category) => category == null || typeof category === 'string',
    )
  )
}

function isValidSchedule(days, periods) {
  if (!Array.isArray(days) || !days.length || !days.every((day) => courseDays.includes(day))) {
    return false
  }
  if (!days.some((day) => WEEKDAYS.includes(day))) return periods === null
  return (
    Array.isArray(periods) &&
    periods.length > 0 &&
    periods.every((period) => PERIODS.includes(period))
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
      !manualCourses.every(
        (row) =>
          isStoredCourse(row, program) &&
          isManualCourseDetails(row) &&
          ((row.修得状況 !== '履修中' && row.開講曜日 === null && row.開講講時 === null) ||
            isValidSchedule(row.開講曜日, row.開講講時)),
      )
    ) {
      return null
    }
    return { meta, records, manualCourses, messages: restoreMessages(saved.messages) }
  } catch {
    return null
  }
}

function serializeState({ meta, records, manualCourses, messages }) {
  return JSON.stringify({ meta, records, manualCourses, messages })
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
        // 保存できない場合も，ブラウザを開いている間は現在の状態を使用できる．
      }
    },
    { detached: true, flush: 'sync' },
  )
}

function registrationResult(store, term, course) {
  const { データベース, 設定ファイル, 課程 } = store.courseData
  return canAddCourse(
    データベース,
    設定ファイル,
    課程,
    store.records,
    store.manualCourses,
    store.meta.現在の学年,
    store.meta.現在の時期,
    term,
    course,
  )
}

function questionGuide({ データベース, 設定ファイル, 課程 }) {
  const examples = getQuestionExamples(データベース, 設定ファイル, 課程)
  return [
    '\n\nこのチャットでは履修について，以下のような質問ができます．',
    ...examples.map((example) => `・${example}`),
  ].join('\n')
}

function registerRequiredCourses(store, intro = '', outro = '') {
  const { データベース, 設定ファイル, 課程, 配当年次の有無 } = store.courseData
  const year = store.meta.現在の学年
  const { 登録する科目の一覧, 自分で登録が必要な必修の科目名の一覧 } = getRequiredCourses(
    データベース,
    設定ファイル,
    課程,
    配当年次の有無,
    store.records,
    store.manualCourses,
    year,
    store.meta.現在の時期,
  )
  const previousCount = store.records.length
  for (const course of 登録する科目の一覧) {
    store.addCourse(course.学期, course)
  }

  const addedCount = store.records.length - previousCount
  let message = `${intro}${year}年の必修科目を${addedCount}件，時間割に登録しました．`
  if (自分で登録が必要な必修の科目名の一覧.length) {
    message +=
      `\n${自分で登録が必要な必修の科目名の一覧.join('，')}は，` +
      '「集中・インターネット」欄から自分のクラスを登録してください．'
    if (!配当年次の有無) message += '配当年次に注意して，今の学年の科目だけを登録してください．'
  }
  store.messages.push(systemMessage(message + outro))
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

      this.messages.push({
        送信者: 'ユーザー',
        内容: { 文: input, 表: [], 入力欄: null, 時間割案: null },
      })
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

      const { データベース } = this.courseData
      const {
        学年: year,
        学期: term,
        見つかった科目の科目コードの一覧: found,
        見つからなかった科目名の一覧: notFound,
        クラスを選ぶ必要がある科目名の一覧: needsClass,
      } = parseCourseList(データベース, input)
      // 1行目が学年のみの場合，term は null
      if (!isPastTerm(this.meta, year, term ?? '春')) {
        this.messages.push(
          systemMessage(
            '1行目に現在より前の学年（例：1年）または学年・学期（例：1年春学期）を書いて送り直してください．',
          ),
        )
        return
      }

      const heading = term ? `${year}年${term}学期` : `${year}年`
      this.$patch((state) => {
        const counts = { 春: 0, 秋: 0 }
        const notYet = new Set()
        const already = new Set()
        for (const course of found) {
          const { 科目名, 開講期間 } = getCourseContent(データベース, course)
          // クラスが違っても，同じ科目は1つまで
          const registered = state.records.find((row) => row.科目コード === course.科目コード)
          if (registered) {
            already.add(getDisplayName({ 科目名, クラス: registered.クラス }))
            continue
          }
          const courseTerm = term ?? 開講期間
          if (!isPastTerm(this.meta, year, courseTerm)) {
            notYet.add(`${科目名}は${year}年${courseTerm}学期の科目のため，まだ登録できません．`)
            continue
          }
          state.records.push({ 学年: year, 学期: courseTerm, ...course, 修得状況: '修得' })
          counts[courseTerm]++
        }

        if (counts.春 + counts.秋 > 0) {
          state.messages.push(systemMessage(pastCoursesResult(year, term, counts)))
        }
        if (notYet.size) state.messages.push(systemMessage([...notYet].join('\n')))

        const isRegisteredManual = (name) =>
          state.manualCourses.some(
            (row) =>
              row.学年 === year && (term === null || row.学期 === term) && row.科目名 === name,
          )
        for (const name of notFound.filter(isRegisteredManual)) already.add(name)
        if (already.size) {
          const lines = [...already].map((name) => `${name}はすでに登録されています．`)
          state.messages.push(systemMessage(lines.join('\n')))
        }

        for (const name of new Set(notFound)) {
          if (isRegisteredManual(name)) continue
          state.messages.push(
            systemMessage(
              `「${name}」がデータベースに見つかりませんでした．` +
                '科目名を間違えた場合は，この入力欄は使わずに，学年（または学年・学期）と正しい科目名をもう一度送ってください．' +
                `\n例）${heading}\n正しい科目名`,
              [],
              { 学年: year, 学期: term, 科目名: name },
            ),
          )
        }

        for (const name of new Set(needsClass)) {
          const candidates = getCourseListCandidates(データベース, name)
          const options = candidates.map(({ 科目名, クラス }) =>
            クラス === null ? 科目名 : `${科目名} クラス${クラス}`,
          )
          const example = options.find((option) => option.includes(' クラス')) ?? options[0] ?? name
          state.messages.push(
            systemMessage(
              `「${name}」の候補から科目名とクラスを選んで送り直してください．` +
                `\n候補：${options.join('，')}\n例）${heading}\n${example}`,
            ),
          )
        }
      })
    },

    finishPastCourses() {
      if (this.meta?.修得済み科目の入力状況 !== '入力中') return
      this.$patch(() => {
        this.meta.修得済み科目の入力状況 = '完了'
        registerRequiredCourses(this, '入力ありがとうございます．', questionGuide(this.courseData))
      })
    },

    handleQuestion(input) {
      if (!this.courseData) return

      if (planRegistrationRequest.test((input ?? '').normalize('NFKC').replace(/\s+/gu, ''))) {
        const latest = this.messages.findLast((message) => message.内容.時間割案)
        if (latest) {
          this.registerPlan(latest.内容.時間割案)
        } else {
          this.messages.push(
            systemMessage('登録できる時間割案がありません．先に時間割案の作成を依頼してください．'),
          )
        }
        return
      }

      const { データベース, 設定ファイル, 課程, 配当年次の有無 } = this.courseData
      const {
        文,
        表,
        時間割案 = null,
      } = answerChat(
        データベース,
        設定ファイル,
        課程,
        配当年次の有無,
        input,
        this.meta,
        this.records,
        this.manualCourses,
      )
      const plan = isTimetablePlan(時間割案)
        ? { ...時間割案, 学年: this.meta.現在の学年, 時期: this.meta.現在の時期 }
        : null
      this.messages.push(systemMessage(文, 表, null, plan))
    },

    registerPlan(plan) {
      if (!this.meta || !isDatedTimetablePlan(plan)) return
      if (plan.学年 !== this.meta.現在の学年 || plan.時期 !== this.meta.現在の時期) {
        this.messages.push(
          systemMessage(
            `この案は${plan.学年}年${plan.時期}に作成した案のため登録できません．` +
              'もう一度，時間割の作成を依頼してください．',
          ),
        )
        return
      }
      const { データベース } = this.courseData

      this.$patch((state) => {
        const beforeRemoval = state.records.length + state.manualCourses.length
        for (const course of plan.外す科目の一覧) {
          this.removeCourse(course.学期, course.科目コード == null ? course.科目名 : course)
        }
        const removedCount = beforeRemoval - state.records.length - state.manualCourses.length

        const beforeAddition = state.records.length
        const failures = []
        for (const course of plan.追加する科目の一覧) {
          const result = this.addCourse(course.学期, course)
          if (result === 'できる') continue
          const content = getCourseContent(データベース, course, ['科目名'])
          const name = content?.科目名 ?? `科目コード${course.科目コード}`
          failures.push(`${name}：${result ?? 'データベースに見つかりません'}`)
        }

        const addedCount = state.records.length - beforeAddition
        const lines = [`${addedCount}件を時間割に登録しました．`]
        if (removedCount) lines.push(`${removedCount}件を時間割から外しました．`)
        if (failures.length) lines.push('登録できなかった科目', ...failures)
        state.messages.push(systemMessage(lines.join('\n')))
      })
    },

    addManualCourse(input) {
      const meta = this.meta
      if (!meta || !isManualCourseDetails(input)) return null

      const { 学年: year, 学期: term, 開講曜日: days, 開講講時: periods, 修得状況: status } = input
      const past = status === '修得'
      if (past && (meta.修得済み科目の入力状況 !== '入力中' || !isPastTerm(meta, year, term))) {
        return null
      }
      if (
        !past &&
        (status !== '履修中' ||
          year !== meta.現在の学年 ||
          !isTerm(term) ||
          !isValidSchedule(days, periods))
      ) {
        return null
      }

      const course = {
        学年: year,
        学期: term,
        科目名: input.科目名.trim(),
        単位: input.単位,
        科目区分1: input.科目区分1,
        科目区分2: input.科目区分2 ?? null,
        科目区分3: input.科目区分3 ?? null,
        科目区分4: input.科目区分4 ?? null,
        開講曜日: past ? null : [...days],
        開講講時: past || periods === null ? null : [...periods],
        修得状況: status,
      }
      let result
      if (past) {
        const duplicate = this.manualCourses.some(
          (row) => sameTerm(row, year, term) && row.科目名 === course.科目名,
        )
        result = duplicate ? '登録済み' : 'できる'
      } else {
        result = registrationResult(this, term, course)
      }
      if (result === 'できる') this.manualCourses.push(course)
      return result
    },

    addCourse(term, course) {
      const reference = courseReference(course)
      if (!this.meta || !reference || !isTerm(term)) return null
      const result = registrationResult(this, term, reference)
      if (result === 'できる') {
        this.records.push({
          学年: this.meta.現在の学年,
          学期: term,
          ...reference,
          修得状況: '履修中',
        })
      }
      return result
    },

    removeCourse(term, course) {
      const year = this.meta?.現在の学年
      if (!canEditTerm(this.meta, year, term)) return

      const reference = courseReference(course)
      const removalList = reference ? this.records : this.manualCourses
      const index = removalList.findIndex(
        (row) =>
          sameTerm(row, year, term) &&
          row.修得状況 === '履修中' &&
          (reference ? isSameCourse(row, reference) : row.科目名 === course),
      )
      if (index !== -1) removalList.splice(index, 1)
    },

    // results は科目コード・クラスまたは科目名と，修得状況の組の配列．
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
        if (term === '秋') registerRequiredCourses(this)
      })
    },

    restoreState() {
      const saved = readStoredState()
      if (!saved) return false

      const courseData = loadData(saved.meta.所属)
      const { meta, messages } = saved
      if (meta.修得済み科目の入力状況 === '入力中' && messages.length === 0) {
        messages.push(systemMessage(pastCoursesPrompt(meta)))
      }
      this.$patch((state) => {
        Object.assign(state, saved, { courseData })
      })
      subscribeToStorage(this)
      return true
    },
  },
})
