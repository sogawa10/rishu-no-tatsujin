import {
  findCourses,
  getCourseContent,
  getEarnedCourses,
  getLabel,
  isSameCourse,
  toCodeObject,
} from './courseData.js'
import { getRegisteredCredits, getShortage } from './credits.js'
import { canAddCourse, getFreeSlots } from './timetable.js'

const WEEKDAYS = ['月', '火', '水', '木', '金', '土']

// 現在の時期から，時間割を組む・確認する学期を決める（4月なら春・秋，9月なら秋のみ）．
// 空ける学期 freeTerm がある場合は，その学期だけにする
function getTargetTerms(currentTerm, freeTerm = null) {
  if (freeTerm != null) return [freeTerm]
  return currentTerm === '9月' ? ['秋'] : ['春', '秋']
}

// 指定した学年・学期の時間割（履修状況とデータベースにない科目）
function getTermTimetable(records, manualCourses, year, term) {
  const inTerm = (row) => row.学年 === year && row.学期 === term
  return { records: records.filter(inTerm), manualCourses: manualCourses.filter(inTerm) }
}

// 時間割に入れる科目を，履修状況の1件の形にする
function toRecord(code, year, term) {
  return { 学年: year, 学期: term, ...toCodeObject(code), 修得状況: '履修中' }
}

// 修得済みか，時間割に登録済み（履修中）の科目の科目コード．
// 同じ科目を2回履修しないよう，クラスが違っても同じ科目コードなら含める
function getTakenCodes(records, manualCourses) {
  const earned = getEarnedCourses(records, manualCourses).修得済み科目コードの一覧
  const registered = records.filter((record) => record.修得状況 === '履修中')
  return new Set([...earned, ...registered].map((course) => course.科目コード))
}

function getCourseLabel(config, program, content) {
  return getLabel(config, program, content.登録者数, content.得点分布)
}

// 科目が使うコマ（例："月-3"）の一覧．集中・インターネットの組はコマを使わない
function getSlotKeys(content) {
  return (content.開講コマ ?? []).flatMap(([day, periods]) =>
    WEEKDAYS.includes(day) && Array.isArray(periods)
      ? periods.map((period) => `${day}-${period}`)
      : [],
  )
}

// 科目が区分の match をすべて満たすか
function matchesCategory(course, match) {
  return Object.entries(match ?? {}).every(([key, value]) => course[key] === value)
}

// 科目が登録必須（must_register）の区分に属するか
function isMustRegister(node, course) {
  if (!matchesCategory(course, node.match)) return false
  if (node.must_register) return true
  return (node.children ?? []).some((child) => isMustRegister(child, course))
}

// 登録必須（must_register）の区分ごとの，最上位からの match をまとめたもの
function getMustRegisterMatches(node, parentMatch = {}) {
  const match = { ...parentMatch, ...node.match }
  if (node.must_register) return [match]
  return (node.children ?? []).flatMap((child) => getMustRegisterMatches(child, match))
}

// 科目が属する区分を，最上位（合計）から順に並べたもの．
// 要素は { 区分, match }．区分は不足単位表と同じ形（例：'選択・A・Ⅰ'），
// match は最上位からの match をまとめたもの（例：{ 科目区分1: '選択', 科目区分2: 'A', ... }）．
// max_credits だけを持つ区分（専攻共通特殊講義）は不足単位表にない区分なので，その上の区分で止める
function getCategoryPath(node, course, parentNames = null, parentMatch = {}) {
  const names = parentNames === null ? [] : [...parentNames, node.id]
  const match = { ...parentMatch, ...node.match }
  const category = { 区分: names.join('・') || node.id, match }
  for (const child of node.children ?? []) {
    const capOnly = child.min_credits == null && child.max_credits != null
    if (!capOnly && matchesCategory(course, child.match)) {
      return [category, ...getCategoryPath(child, course, names, match)]
    }
  }
  return [category]
}

// 科目が属する区分のうち，不足単位表で不足単位数が残る一番下の区分（例：'選択・A・Ⅰ'）
function getShortageCategory(config, shortageTable, course) {
  const short = new Set(shortageTable.filter((row) => row.不足単位数 > 0).map((row) => row.区分))
  return getCategoryPath(config.requirements, course).findLast(({ 区分 }) => short.has(区分)).区分
}

// 卒業・修了までの不足単位数
function getTotalShortage(database, config, records, manualCourses) {
  return getShortage(database, config, records, manualCourses)['卒業・修了までの不足単位数']
}

// 曜日を空けるときに外さない科目：科目区分1が必修の科目と，登録必須の区分の科目
function isRequired(config, course) {
  return course.科目区分1 === '必修' || isMustRegister(config.requirements, course)
}

// 空ける曜日 day に登録されている，対象の学期の時間割（現在の学年・履修中）の科目を，
// 外す科目（必修と登録必須の区分の科目以外）と外せない科目（必修と登録必須の区分の科目）に分ける．
// 外す科目は { 科目コード, クラス, 学期 } で表す．データベースにない科目は，科目コード・クラスを null とし，科目名で表す．
// 外せない科目は科目名で表す（データベースにない科目も含む．同じ科目名は1つにまとめる）
function splitDayCourses(database, config, records, manualCourses, currentYear, terms, day) {
  const inTimetable = (row) =>
    row.学年 === currentYear && terms.includes(row.学期) && row.修得状況 === '履修中'

  const removed = []
  const keptNames = []
  const keep = (name) => {
    if (!keptNames.includes(name)) keptNames.push(name)
  }
  for (const record of records.filter(inTimetable)) {
    const content = getCourseContent(database, record)
    if (!content || !(content.開講コマ ?? []).some(([d]) => d === day)) continue
    if (isRequired(config, content)) keep(content.科目名)
    else removed.push({ ...toCodeObject(record), 学期: record.学期 })
  }
  for (const manual of manualCourses.filter(inTimetable)) {
    if (!(manual.開講曜日 ?? []).includes(day)) continue
    if (isRequired(config, manual)) keep(manual.科目名)
    else removed.push({ 科目コード: null, クラス: null, 科目名: manual.科目名, 学期: manual.学期 })
  }
  return { removed, keptNames }
}

// 外す科目を除いた履修状況とデータベースにない科目
function withoutRemoved(records, manualCourses, removed, currentYear) {
  const isRemoved = (row) =>
    row.学年 === currentYear &&
    removed.some(
      (course) =>
        course.学期 === row.学期 &&
        (course.科目コード == null
          ? row.科目コード == null && course.科目名 === row.科目名
          : isSameCourse(course, row)),
    )
  return {
    records: records.filter((record) => !(record.修得状況 === '履修中' && isRemoved(record))),
    manualCourses: manualCourses.filter(
      (manual) => !(manual.修得状況 === '履修中' && isRemoved(manual)),
    ),
  }
}

// 学期 term の空きコマに入る追加候補を選ぶ．
// records と manualCourses は store の履修状況とデータベースにない科目（すべて）．
// shortageTable は getShortage の不足単位表，freeSlots は getFreeSlots の空きコマの一覧．
// 戻り値は，採用した順の { 科目コード, クラス, 理由 } の一覧
export function getCandidateCourses(
  database,
  config,
  program,
  hasAssignedYear,
  records,
  manualCourses,
  shortageTable,
  term,
  freeSlots,
  currentYear,
) {
  // 1. 空きコマごとに，その学期に開講される科目を探す
  const codes = []
  for (const slot of freeSlots) {
    const found = findCourses(database, {
      開講期間: term,
      開講コマ: [slot.開講曜日, slot.開講講時],
    })
    for (const code of found) {
      if (!codes.some((c) => isSameCourse(c, code))) codes.push(code)
    }
  }

  // 2. 未修得で時間割に含まれず，配当年次が現在の学年以下の科目に絞る
  // （週2回以上の科目は，開講コマのすべてが空きコマの一覧にあるものだけにする）
  // 3. ラベルを求め，4. の並べ方に使う情報をまとめる
  const taken = getTakenCodes(records, manualCourses)
  const freeSlotKeys = freeSlots.map((slot) => `${slot.開講曜日}-${slot.開講講時}`)
  const totalShortage = shortageTable[shortageTable.length - 1].不足単位数
  const courses = []
  for (const code of codes) {
    if (taken.has(code.科目コード)) continue
    const content = getCourseContent(database, code)
    if (hasAssignedYear && content.配当年次 > currentYear) continue
    if (!getSlotKeys(content).every((key) => freeSlotKeys.includes(key))) continue

    const mustRegister =
      hasAssignedYear &&
      content.配当年次 === currentYear &&
      isMustRegister(config.requirements, content)
    // 不足単位が残る区分の科目：加えると卒業・修了までの不足単位数が減る科目
    const withCourse = [...records, toRecord(code, currentYear, term)]
    const fillsShortage =
      getTotalShortage(database, config, withCourse, manualCourses) < totalShortage
    const recommended = getCourseLabel(config, program, content) === 'おすすめ'
    courses.push({ code, content, mustRegister, fillsShortage, recommended })
  }

  // 採用した科目に付ける理由
  const getReason = ({ content, mustRegister, fillsShortage }) => {
    if (mustRegister) return '登録必須'
    if (!fillsShortage) return '空きコマに入る'
    const category = getShortageCategory(config, shortageTable, content)
    if (category === config.requirements.id) {
      return `${program === '大学院' ? '修了' : '卒業'}に必要な単位を補う`
    }
    return `${category}の不足を補う`
  }

  // 4. ①登録必須の区分の科目 ②不足単位が残る区分の科目 ③それ以外の科目 の順．
  // ②と③の中では，おすすめの科目を先にする
  const rank = (course) => {
    if (course.mustRegister) return 0
    return (course.fillsShortage ? 1 : 3) + (course.recommended ? 0 : 1)
  }
  courses.sort((a, b) => rank(a) - rank(b))

  // 5. ①はすべて採用し，②③は登録上限（大学院は合計の不足単位数が0になる）まで採用する．
  // 同じコマに1科目だけ入れることや，週2回以上の科目の開講コマがすべて空いていることは，
  // 採用した科目を時間割に入れたものとして canAddCourse で確かめる
  // （変更できない学期の判定は，対象の学期を決める側で行うため，現在の時期は渡さない）
  const picked = []
  let remaining = totalShortage
  for (const course of courses) {
    if (picked.some((code) => code.科目コード === course.code.科目コード)) continue

    const working = [...records, ...picked.map((code) => toRecord(code, currentYear, term))]
    const result = canAddCourse(
      database,
      config,
      program,
      working,
      manualCourses,
      currentYear,
      null,
      term,
      course.code,
    )
    const canAdd = result === 'できる' || (course.mustRegister && result === '上限超過')
    if (!canAdd) continue

    // 大学院は，合計の不足単位数が0になるまで，不足単位数が減る科目だけを採用する
    // （必修の研究実験は集中のため空きコマからは探せず，選択の科目だけでは0にならないため）
    if (program === '大学院' && !course.mustRegister) {
      const withCourse = [...working, toRecord(course.code, currentYear, term)]
      const after = getTotalShortage(database, config, withCourse, manualCourses)
      if (after >= remaining) continue
      remaining = after
    }
    picked.push({ ...course.code, 理由: getReason(course) })
  }
  return picked
}

// 対象の学期ごとに空きコマを求め，追加候補を選ぶ．
// 秋学期は，春学期に選んだ候補も時間割に入れたものとして求める（年間の登録上限と不足単位数を合わせるため）．
// 空ける曜日 day がある場合は，その曜日のコマを空きコマから除く（外す科目は呼ぶ側で除いておく）
function pickCandidates(
  database,
  config,
  program,
  hasAssignedYear,
  records,
  manualCourses,
  currentYear,
  currentTerm,
  day = null,
  freeTerm = null,
) {
  let working = records
  const picked = []
  for (const term of getTargetTerms(currentTerm, freeTerm)) {
    const timetable = getTermTimetable(working, manualCourses, currentYear, term)
    const freeSlots = getFreeSlots(database, timetable.records, timetable.manualCourses).filter(
      (slot) => slot.開講曜日 !== day,
    )
    const { 不足単位表 } = getShortage(database, config, working, manualCourses)
    const codes = getCandidateCourses(
      database,
      config,
      program,
      hasAssignedYear,
      working,
      manualCourses,
      不足単位表,
      term,
      freeSlots,
      currentYear,
    )
    picked.push(...codes)
    working = [...working, ...codes.map((code) => toRecord(code, currentYear, term))]
  }
  return picked
}

// 時間割の高難易度の科目ごとに，同じ区分のおすすめの科目で，
// 空きコマか元の科目と同じコマに入るものを，理由を付けて代替候補とする
function findAlternatives(
  database,
  config,
  program,
  hasAssignedYear,
  records,
  manualCourses,
  currentYear,
  currentTerm,
) {
  const terms = getTargetTerms(currentTerm)
  const taken = getTakenCodes(records, manualCourses)

  const freeSlotKeys = {}
  for (const term of terms) {
    const timetable = getTermTimetable(records, manualCourses, currentYear, term)
    const freeSlots = getFreeSlots(database, timetable.records, timetable.manualCourses)
    freeSlotKeys[term] = freeSlots.map((slot) => `${slot.開講曜日}-${slot.開講講時}`)
  }

  const timetableRecords = records.filter(
    (record) =>
      record.学年 === currentYear && terms.includes(record.学期) && record.修得状況 === '履修中',
  )
  const alternatives = []
  for (const record of timetableRecords) {
    const original = getCourseContent(database, record)
    if (!original || getCourseLabel(config, program, original) !== '高難易度') continue

    const { 区分, match } = getCategoryPath(config.requirements, original).at(-1)
    const sameCategory = Object.keys(match).length ? findCourses(database, match) : []
    const candidates = []
    for (const code of sameCategory) {
      if (taken.has(code.科目コード)) continue
      const content = getCourseContent(database, code)
      if (!terms.includes(content.開講期間)) continue
      if (hasAssignedYear && content.配当年次 > currentYear) continue
      if (getCourseLabel(config, program, content) !== 'おすすめ') continue

      // 空きコマか，元の科目のコマ（同じ学期のとき）に入るか
      const originalKeys = content.開講期間 === original.開講期間 ? getSlotKeys(original) : []
      const usable = [...freeSlotKeys[content.開講期間], ...originalKeys]
      const slotKeys = getSlotKeys(content)
      if (!slotKeys.every((key) => usable.includes(key))) continue

      const slot = slotKeys.some((key) => originalKeys.includes(key)) ? '同じコマ' : '空きコマ'
      candidates.push({ ...code, 理由: `同じ区分（${区分}）で，${slot}に入る` })
    }

    alternatives.push({ 高難易度の科目: toCodeObject(record), 代替候補の一覧: candidates })
  }
  return alternatives
}

// 現在の学年の必修の科目（登録必須の区分の科目を含む）のうち，時間割に自動で登録する科目．
// records と manualCourses は store の履修状況とデータベースにない科目（すべて）
export function getRequiredCourses(
  database,
  config,
  program,
  hasAssignedYear,
  records,
  manualCourses,
  currentYear,
  currentTerm,
) {
  const conditions = [{ 科目区分1: '必修' }, ...getMustRegisterMatches(config.requirements)]
  const taken = getTakenCodes(records, manualCourses)
  const isSplit = (code) => database.filter((row) => row.科目コード === code.科目コード).length > 1

  const toRegister = []
  const selfRegisterNames = []
  let working = records
  const add = (code, term) => {
    toRegister.push({ ...code, 学期: term })
    taken.add(code.科目コード)
    working = [...working, toRecord(code, currentYear, term)]
  }
  // 追加後も，春学期・秋学期とも登録上限を超えないか（学部のみ）
  const withinCap = (code, term) => {
    if (program !== '学部') return true
    const yearRecords = [...working, toRecord(code, currentYear, term)].filter(
      (record) => record.学年 === currentYear,
    )
    const yearManual = manualCourses.filter((manual) => manual.学年 === currentYear)
    return ['春', '秋'].every(
      (t) =>
        getRegisteredCredits(database, config, yearRecords, yearManual, t).残り登録可能単位数 >= 0,
    )
  }

  for (const term of getTargetTerms(currentTerm)) {
    // 2. 必修の科目と登録必須の区分の科目を探す（必修を先にする）
    const codes = []
    for (const condition of conditions) {
      const attributes = { ...condition, 開講期間: term }
      if (hasAssignedYear) attributes.配当年次 = currentYear
      for (const code of findCourses(database, attributes)) {
        if (!codes.some((c) => isSameCourse(c, code))) codes.push(code)
      }
    }

    for (const code of codes) {
      // 3. 修得済み・登録済みの科目を除く
      if (taken.has(code.科目コード)) continue
      const content = getCourseContent(database, code)
      const slotKeys = getSlotKeys(content)

      // 4. 集中・インターネットの科目
      if (slotKeys.length === 0) {
        if (!isSplit(code)) add(code, term)
        else if (!selfRegisterNames.includes(content.科目名)) selfRegisterNames.push(content.科目名)
        continue
      }

      // 5. 開講コマがすべて空きコマに入る科目
      const timetable = getTermTimetable(working, manualCourses, currentYear, term)
      const freeSlotKeys = getFreeSlots(database, timetable.records, timetable.manualCourses).map(
        (slot) => `${slot.開講曜日}-${slot.開講講時}`,
      )
      if (!slotKeys.every((key) => freeSlotKeys.includes(key))) continue
      if (!withinCap(code, term)) continue
      add(code, term)
    }
  }
  return {
    登録する科目の一覧: toRegister,
    自分で登録が必要な必修の科目名の一覧: selfRegisterNames,
  }
}

// records と manualCourses は store の履修状況とデータベースにない科目（すべて）．
// freeDay は空ける曜日（"月"〜"土"）．空ける曜日がない場合は null（省略可）で，
// 外す科目の一覧と外せない科目名の一覧はどちらも空の一覧になる．
// freeTerm は空ける学期（"春" または "秋"）．指定がない場合は null（省略可）
export function planTimetable(
  database,
  config,
  program,
  hasAssignedYear,
  records,
  manualCourses,
  currentYear,
  currentTerm,
  freeDay = null,
  freeTerm = null,
) {
  const { 不足単位表 } = getShortage(database, config, records, manualCourses)

  // 空ける曜日がある場合は，その曜日の必修と登録必須の区分の科目以外を外したものとして追加候補を選ぶ
  const { removed, keptNames } =
    freeDay == null
      ? { removed: [], keptNames: [] }
      : splitDayCourses(
          database,
          config,
          records,
          manualCourses,
          currentYear,
          getTargetTerms(currentTerm, freeTerm),
          freeDay,
        )
  const rest = withoutRemoved(records, manualCourses, removed, currentYear)
  const candidates = pickCandidates(
    database,
    config,
    program,
    hasAssignedYear,
    rest.records,
    rest.manualCourses,
    currentYear,
    currentTerm,
    freeDay,
    freeTerm,
  )
  return {
    不足単位表,
    追加候補の一覧: candidates,
    外す科目の一覧: removed,
    外せない科目名の一覧: keptNames,
  }
}

// 不足単位表は，時間割の科目（履修中）をすべて修得した場合の見込み
export function checkTimetable(
  database,
  config,
  program,
  hasAssignedYear,
  records,
  manualCourses,
  currentYear,
  currentTerm,
) {
  const args = [
    database,
    config,
    program,
    hasAssignedYear,
    records,
    manualCourses,
    currentYear,
    currentTerm,
  ]
  const { 不足単位表 } = getShortage(database, config, records, manualCourses)
  return {
    不足単位表,
    追加候補の一覧: pickCandidates(...args),
    代替案: findAlternatives(...args),
  }
}
