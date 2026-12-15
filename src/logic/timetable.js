import {
  findCourses,
  getCourseContent,
  getEarnedCourses,
  toCodeObject,
  isSameCourse,
  getLabel,
} from './courseData.js'
// credits.js の getRegisteredCredits は { 登録単位数, 上限, 残り登録可能単位数, 登録不足 } を返すものとして使う.
import { getRegisteredCredits } from './credits.js'

const WEEKDAYS = ['月', '火', '水', '木', '金', '土']
const PERIODS = [1, 2, 3, 4, 5, 6, 7]
const COURSE_ATTRIBUTES = [
  '科目名',
  '科目区分1',
  '科目区分2',
  '科目区分3',
  '科目区分4',
  '単位',
  '開講コマ',
]

/**
 * 科目の開講コマ(曜日と講時の組の一覧 [[曜日, 講時の配列 or null], ...])を返す.
 * データベースの科目は, 開講コマをそのまま返す.
 * データベースにない科目は, 入力された開講曜日・開講講時から作る(曜日ごとに, 講時は同じもの).
 * 開講曜日がnull(過去に修得した科目として入力したもの)の科目は, 空の配列を返す.
 */
function getSlotPairs(course) {
  if (Array.isArray(course['開講コマ'])) {
    return course['開講コマ']
  }
  const days = course['開講曜日']
  if (!Array.isArray(days)) {
    return []
  }
  const periods = Array.isArray(course['開講講時']) ? course['開講講時'] : null
  return days.map((day) => [day, periods])
}

// 曜日と講時から, 使うコマ({ 開講曜日, 開講講時 })の一覧. 集中・インターネットの組はコマを使わない.
function getSlots(day, periods) {
  if (!WEEKDAYS.includes(day) || !Array.isArray(periods)) {
    return []
  }
  return periods.map((period) => ({ 開講曜日: day, 開講講時: period }))
}

// 科目の使うコマの一覧(開講コマのすべての組)
function getCourseSlots(course) {
  return getSlotPairs(course).flatMap(([day, periods]) => getSlots(day, periods))
}

const slotKey = (slot) => `${slot['開講曜日']}-${slot['開講講時']}`

/**
 * 時間割の科目の一覧を, 時間割に表示する形の要素にそろえる.
 * 要素: { 科目コード, クラス, 科目名, 科目区分1〜4, 単位, 開講曜日(配列), 開講講時(配列 or null) }
 * データベースの科目はgetCourseContentで取得し, 開講コマの組ごとに別の要素にする
 *   (開講曜日: [曜日], 開講講時: [講時...]. 集中・インターネットの組の開講講時は null).
 * データベースにない科目は, 入力された開講曜日・開講講時をそのまま用いる(科目コード, クラスはnull).
 * 履修状況の科目がデータベースに見つからない場合は, その科目だけ飛ばす.
 */
function getEntries(database, records, manualCourses) {
  const entries = []
  for (const record of records) {
    const content = getCourseContent(database, record, COURSE_ATTRIBUTES)
    if (content === null) {
      continue
    }
    const base = {
      ...toCodeObject(record),
      科目名: content['科目名'],
      科目区分1: content['科目区分1'],
      科目区分2: content['科目区分2'],
      科目区分3: content['科目区分3'],
      科目区分4: content['科目区分4'],
      単位: content['単位'],
    }
    const pairs = getSlotPairs(content)
    if (pairs.length === 0) {
      entries.push({ ...base, 開講曜日: null, 開講講時: null })
    }
    for (const [day, periods] of pairs) {
      entries.push({ ...base, 開講曜日: [day], 開講講時: periods ?? null })
    }
  }
  for (const manual of manualCourses) {
    entries.push({
      科目コード: null,
      クラス: null,
      科目名: manual['科目名'],
      科目区分1: manual['科目区分1'] ?? null,
      科目区分2: manual['科目区分2'] ?? null,
      科目区分3: manual['科目区分3'] ?? null,
      科目区分4: manual['科目区分4'] ?? null,
      単位: manual['単位'],
      開講曜日: manual['開講曜日'] ?? null,
      開講講時: manual['開講講時'] ?? null,
    })
  }
  return entries
}

// 要素の使うコマ({ 開講曜日, 開講講時 })の一覧. 開講曜日は配列で, 曜日ごとに同じ講時を使う.
function getEntrySlots(entry) {
  const days = Array.isArray(entry['開講曜日']) ? entry['開講曜日'] : []
  return days.flatMap((day) => getSlots(day, entry['開講講時']))
}

/**
 * 指定した学期の時間割の科目を, 時間割に表示する形で返す.
 * records: 履修状況(指定した学期の時間割). manualCourses: データベースにない科目(指定した学期の時間割).
 * 戻り値: {
 *   コマの科目: 曜日・講時のコマの科目の一覧,
 *   集中・インターネットの科目: 「集中・インターネット」欄の科目の一覧(同じ形)
 * }
 * 一覧の要素は { 科目コード, クラス, 科目名, 科目区分1〜4, 単位, 開講曜日, 開講講時 }.
 * 開講曜日は配列(例: ["月"]), 開講講時は配列(集中・インターネットは null).
 * データベースの週2回以上の科目は, 開講コマの組ごとに別の要素にする.
 * データベースにない科目は, 入力された開講曜日・開講講時をそのまま用いる.
 * 必修と選択の色分けは, 科目区分1をもとに呼び出し側で行う.
 * 履修状況にデータベースに見つからない科目がある場合は, その科目だけ飛ばして残りを返す.
 */
export function getTermCourses(database, records, manualCourses) {
  const entries = getEntries(database, records, manualCourses)
  const slotCourses = []
  const intensiveCourses = []
  for (const entry of entries) {
    const days = Array.isArray(entry['開講曜日']) ? entry['開講曜日'] : []
    ;(days.some((day) => WEEKDAYS.includes(day)) ? slotCourses : intensiveCourses).push(entry)
  }
  return {
    コマの科目: slotCourses,
    '集中・インターネットの科目': intensiveCourses,
  }
}

/**
 * 指定した学期の時間割の空きコマ(月〜土×1〜7講時から, 埋まっているコマを除いたもの)を返す.
 * records: 履修状況(指定した学期の時間割). manualCourses: データベースにない科目(指定した学期の時間割).
 * 戻り値: [{ 開講曜日, 開講講時 }]
 * 集中・インターネットの科目はコマを占有しない.
 * 履修状況にデータベースに見つからない科目がある場合は, その科目だけ飛ばして残りで求める.
 */
export function getFreeSlots(database, records, manualCourses) {
  const entries = getEntries(database, records, manualCourses)
  const occupied = new Set()
  for (const entry of entries) {
    for (const slot of getEntrySlots(entry)) {
      occupied.add(slotKey(slot))
    }
  }
  const freeSlots = []
  for (const day of WEEKDAYS) {
    for (const period of PERIODS) {
      const slot = { 開講曜日: day, 開講講時: period }
      if (!occupied.has(slotKey(slot))) {
        freeSlots.push(slot)
      }
    }
  }
  return freeSlots
}

/**
 * そのコマ(学期・開講曜日・開講講時)に開講される科目を, ラベル付きで返す.
 * 「集中・インターネット」欄から開いたとき(day, period が null)は,
 * 開講コマの曜日が集中またはインターネットの科目を返す(集中とインターネットの両方).
 * day に "集中" または "インターネット" を渡した場合は, その曜日の科目だけを返す.
 * 次の科目は一覧から除く(どちらもクラスまで区別する):
 *   修得済みの科目 / 時間割に登録済み(修得状況が「履修中」)の科目
 * また, 配当年次が現在の学年より上の科目も除く(配当年次がない情報工学専攻は絞り込まない).
 * records: 履修状況(すべて).
 * hasAssignedYear: 配当年次の有無. currentYear: 現在の学年.
 * 戻り値: [{ 科目コード, クラス, 科目名, 科目区分1〜4, 単位, ラベル }]
 */
export function getSlotCourses(
  database,
  config,
  program,
  term,
  day,
  period,
  records,
  hasAssignedYear,
  currentYear,
) {
  let codes
  if (day === null || day === undefined) {
    codes = []
    for (const intensiveDay of ['集中', 'インターネット']) {
      for (const code of findCourses(database, {
        開講期間: term,
        開講コマ: [intensiveDay, null],
      })) {
        if (!codes.some((c) => isSameCourse(c, code))) {
          codes.push(code)
        }
      }
    }
  } else {
    // 集中・インターネットの科目は開講講時が null なので, period が null のときは曜日だけで検索する
    codes = findCourses(database, { 開講期間: term, 開講コマ: [day, period ?? null] })
  }

  const earnedCodes = getEarnedCourses(records, [])['修得済み科目コードの一覧']
  const registeredCodes = records
    .filter((record) => record['修得状況'] === '履修中')
    .map(toCodeObject)
  const excluded = [...earnedCodes, ...registeredCodes]

  return codes
    .filter((code) => !excluded.some((e) => isSameCourse(e, code)))
    .filter(
      (code) =>
        !hasAssignedYear ||
        getCourseContent(database, code, ['配当年次'])['配当年次'] <= currentYear,
    )
    .map((code) => {
      const content = getCourseContent(database, code, [
        '科目名',
        '科目区分1',
        '科目区分2',
        '科目区分3',
        '科目区分4',
        '単位',
        '登録者数',
        '得点分布',
      ])
      return {
        ...toCodeObject(code),
        科目名: content['科目名'],
        科目区分1: content['科目区分1'],
        科目区分2: content['科目区分2'],
        科目区分3: content['科目区分3'],
        科目区分4: content['科目区分4'],
        単位: content['単位'],
        ラベル: getLabel(config, program, content['登録者数'], content['得点分布']),
      }
    })
}

/**
 * 科目を指定した学期の時間割に登録できるかを返す(登録の可否).
 * 返す値: "できる" / "変更できない学期" / "修得済み" / "登録済み" / "同じコマに登録済み" / "上限超過"
 * 登録する科目がデータベースに見つからない場合は null を返す.
 * 履修状況の科目がデータベースに見つからない場合は, その科目だけ飛ばして判定する.
 * records: 履修状況(すべて). manualCourses: データベースにない科目(すべて).
 * course: データベースの科目は科目コード { 科目コード, クラス } (クラスがない科目は クラス: null).
 *         データベースにない科目は, その科目の内容(科目名, 単位, 科目区分1〜4, 開講曜日, 開講講時,
 *         あれば学年・学期).
 */
export function canAddCourse(
  database,
  config,
  program,
  records,
  manualCourses,
  currentYear,
  currentTerm,
  term,
  course,
) {
  // 1. 現在の時期が9月で, 学期が春学期の場合は変更できない
  if (currentTerm === '9月' && term === '春') {
    return '変更できない学期'
  }

  // 2. 修得済み・登録済み
  const isManual =
    typeof course === 'object' &&
    course !== null &&
    (course['科目コード'] === undefined || course['科目コード'] === null)
  if (isManual) {
    // データベースにない科目: 同じ学年・学期に同じ科目名があれば登録済み
    // (同じ名前で2回登録されると, 削除のときに両方消えてしまうため)
    const year = course['学年'] ?? currentYear
    const courseTerm = course['学期'] ?? term
    const duplicated = manualCourses.some(
      (m) => m['学年'] === year && m['学期'] === courseTerm && m['科目名'] === course['科目名'],
    )
    if (duplicated) {
      return '登録済み'
    }
  } else {
    const earnedCodes = getEarnedCourses(records, manualCourses)['修得済み科目コードの一覧']
    if (earnedCodes.some((code) => isSameCourse(code, course))) {
      return '修得済み'
    }
    // 集中・インターネットの科目はコマを使わないため, 時間割に登録済みかどうかを別に確かめる
    const registered = records.some(
      (record) => record['修得状況'] === '履修中' && isSameCourse(record, course),
    )
    if (registered) {
      return '登録済み'
    }
  }

  // 3. 同じコマを使う科目がないか(集中・インターネットの組はコマを使わないため判定しない)
  const content = isManual ? course : getCourseContent(database, course, ['開講コマ', '単位'])
  if (content === null) {
    return null
  }
  const newSlots = getCourseSlots(content)
  if (newSlots.length > 0) {
    const termRecords = records.filter((r) => r['学年'] === currentYear && r['学期'] === term)
    const termManual = manualCourses.filter((m) => m['学年'] === currentYear && m['学期'] === term)
    const termEntries = getEntries(database, termRecords, termManual)
    const occupied = new Set()
    for (const entry of termEntries) {
      for (const slot of getEntrySlots(entry)) {
        occupied.add(slotKey(slot))
      }
    }
    if (newSlots.some((slot) => occupied.has(slotKey(slot)))) {
      return '同じコマに登録済み'
    }
  }

  // 4. 学部の場合は, 追加後の登録単位数がその学期の上限または年間の上限を超えないか
  if (program === '学部') {
    const yearRecords = records.filter((r) => r['学年'] === currentYear)
    const yearManual = manualCourses.filter((m) => m['学年'] === currentYear)
    const newRecords = isManual
      ? yearRecords
      : [
          ...yearRecords,
          { 学年: currentYear, 学期: term, ...toCodeObject(course), 修得状況: '履修中' },
        ]
    const newManual = isManual
      ? [...yearManual, { ...course, 学年: currentYear, 学期: term, 修得状況: '履修中' }]
      : yearManual

    const after = getRegisteredCredits(database, config, newRecords, newManual, term)
    if (
      after['上限'] !== null &&
      after['上限'] !== undefined &&
      after['登録単位数'] > after['上限']
    ) {
      return '上限超過'
    }
    const annualCap = config.annual_credit_cap
    if (annualCap !== null && annualCap !== undefined) {
      const otherTerm = term === '春' ? '秋' : '春'
      const other = getRegisteredCredits(database, config, newRecords, newManual, otherTerm)
      if (after['登録単位数'] + other['登録単位数'] > annualCap) {
        return '上限超過'
      }
    }
  }

  // 5. いずれにも当てはまらなければ登録できる
  return 'できる'
}
