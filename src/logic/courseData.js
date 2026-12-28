import { load } from 'js-yaml'

// src/data の科目データベース(JSON)と, src/config の設定ファイル(YAML)を, Vite のビルド時に読み込む.
// ブラウザ上のみで動作するため, ファイルの読み込み(fs)は使わない. このファイルは src/logic/ に置く.
// 設定ファイルは文字列(?raw)として読み込み, js-yaml で変換する.
const DATA_FILES = import.meta.glob('../data/*.json', { eager: true, import: 'default' })
const CONFIG_FILES = import.meta.glob('../config/*.yaml', {
  eager: true,
  query: '?raw',
  import: 'default',
})

// 所属ごとのファイル名(data/<名前>.json, config/<名前>.yaml)
const AFFILIATION_FILES = {
  インテリジェント情報工学科: 'intelligent',
  情報システムデザイン学科: 'systemDesign',
  情報工学専攻: 'infoEngineering',
}
// 同志社科目のデータベース(data/doshisha.json)の名前
const DOSHISHA_DATA_NAME = 'doshisha'

/**
 * 所属に対応するデータベースと設定ファイルを読み込む.
 * 課程が学部の場合は, 同志社科目のデータベースも読み込み,
 * 所属のデータベースとつなげて1つのデータベースとして返す.
 * 所属が情報工学専攻なら, 課程を大学院, 配当年次の有無をなしとする.
 * それ以外は, 課程を学部, 配当年次の有無をありとする.
 * 戻り値: { データベース, 設定ファイル, 課程("学部"/"大学院"), 配当年次の有無 }
 */
export function loadData(affiliation) {
  const fileName = AFFILIATION_FILES[affiliation]
  if (fileName === undefined) {
    throw new Error(`未対応の所属です: ${affiliation}`)
  }
  const config = getCourseConfig(fileName)
  const program = getProgram(config.program)
  let data = getCourseData(fileName)
  if (program === '学部') {
    data = data.concat(getCourseData(DOSHISHA_DATA_NAME))
  }
  const hasYear = program !== '大学院'

  return {
    データベース: data,
    設定ファイル: config,
    課程: program,
    配当年次の有無: hasYear,
  }
}

function getCourseConfig(name) {
  const file = CONFIG_FILES[`../config/${name}.yaml`]
  if (file === undefined) {
    throw new Error(`設定ファイルが見つかりません: config/${name}.yaml`)
  }
  return load(file)
}

function getCourseData(name) {
  const data = DATA_FILES[`../data/${name}.json`]
  if (data === undefined) {
    throw new Error(`データベースが見つかりません: data/${name}.json`)
  }
  return data
}

// 専攻なら大学院, それ以外は学部
function getProgram(programCourse) {
  return programCourse.includes('専攻') ? '大学院' : '学部'
}

/**
 * 科目コードの値(クラスがない科目は科目コードそのもの, クラスがある科目は { 科目コード, クラス })
 * を { 科目コード, クラス } の形にそろえる. クラスがない場合のクラスは null.
 * 科目(データベースの1件, 履修状況の1件)も, 科目コードとクラスを持つので同じ形にそろえられる.
 */
export function toCodeObject(code) {
  if (typeof code === 'object' && code !== null) {
    return { 科目コード: code['科目コード'], クラス: code['クラス'] ?? null }
  }
  return { 科目コード: code, クラス: null }
}

/**
 * 2つの科目コード(または科目)が同じ科目か.
 * クラスまで区別する(クラス2とクラス3は別の科目).
 */
export function isSameCourse(a, b) {
  const x = toCodeObject(a)
  const y = toCodeObject(b)
  return x['科目コード'] === y['科目コード'] && x['クラス'] === y['クラス']
}

// クラスがある科目は, 同じ科目名を区別できるようにクラスも付けた表示名にする
export function getDisplayName(course) {
  return course.クラス == null ? course.科目名 : `${course.科目名}（クラス${course.クラス}）`
}

// 科目区分の表示(例: 「選択 A・Ⅰ・1d」「必修」). 値のない区分は省く
export function getCategoryText(course) {
  const rest = [course.科目区分2, course.科目区分3, course.科目区分4].filter(Boolean).join('・')
  return rest ? `${course.科目区分1} ${rest}` : course.科目区分1
}

/**
 * データベースの値 value が, 検索の値 expected に一致するか.
 * value が配列(担当者など)の場合は, expected を含めば一致とする.
 * expected が配列の場合は, そのすべてを含めば一致とする.
 */
function matches(value, expected) {
  if (Array.isArray(value)) {
    const wanted = Array.isArray(expected) ? expected : [expected]
    return wanted.every((w) => value.includes(w))
  }
  return value === expected
}

// 科目の属性 key が, 検索の値 expected に一致するか(開講コマは [曜日, 講時] の1コマで判定する)
function matchesAttribute(course, key, expected) {
  if (key === '開講コマ') {
    const [day, period] = expected
    const pairs = course['開講コマ']
    return (
      Array.isArray(pairs) &&
      pairs.some(
        ([d, periods]) =>
          d === day &&
          (period === undefined ||
            period === null ||
            (Array.isArray(periods) && periods.includes(period))),
      )
    )
  }
  return matches(course[key], expected)
}

/**
 * 入力した属性すべてに一致する科目をデータベースから検索し, 科目コードの一覧を返す.
 * 科目コードは, 常に { 科目コード, クラス } の組で返す(クラスがない科目は クラス: null).
 * 入力しなかった属性(undefined / null)は検索の条件に含めない. 属性は1つ以上入力する.
 * 属性は, データベースの属性名(科目名, クラス, 配当年次, 単位, 科目区分1〜4, 備考, 授業形態,
 * 開講期間, 開講コマ, 担当者など)をキーにしたオブジェクトで渡す. 科目コードは指定できない.
 * 担当者などの配列の属性は, 入力の値を含めば一致とする.
 * 開講コマは1コマ [曜日, 講時] を入力し, 開講コマにその曜日の組があって, その講時を含めば一致とする
 * (講時が null または省略の場合は, 曜日だけで判定する).
 * 例: findCourses(db, { 開講期間: "春", 開講コマ: ["水", 3] })
 *     で, 春学期の水曜3講時の科目を検索できる.
 *     findCourses(db, { 開講期間: "春", 開講コマ: ["集中", null] }) で, 集中の科目を検索できる.
 */
export function findCourses(database, attributes = {}) {
  if ('科目コード' in attributes) {
    throw new Error('findCourses では科目コード以外の属性を指定してください')
  }
  const conditions = Object.entries(attributes).filter(
    ([, expected]) => expected !== undefined && expected !== null,
  )
  if (conditions.length === 0) {
    throw new Error('属性を1つ以上入力してください')
  }
  return database
    .filter((course) =>
      conditions.every(([key, expected]) => matchesAttribute(course, key, expected)),
    )
    .map(toCodeObject)
}

/**
 * 科目コードが一致する科目をデータベースから検索し, 指定した属性の値を { 属性名: 値 } で返す.
 * code は科目コード(クラスがない科目)または { 科目コード, クラス } (クラスがある科目).
 * attributes を省略した場合はすべての属性を返す.
 * 科目が見つからない場合は null を返す.
 * 科目にない属性(情報工学専攻の配当年次など)は null とする.
 */
export function getCourseContent(database, code, attributes = null) {
  const course = database.find((c) => isSameCourse(c, code))
  if (course === undefined) {
    return null
  }
  if (attributes === null || attributes === undefined) {
    return { ...course }
  }
  return Object.fromEntries(attributes.map((a) => [a, course[a] ?? null]))
}

/**
 * 修得済みの科目を返す.
 * records: 履修状況. manualCourses: データベースにない科目.
 * 戻り値: { 修得済み科目コードの一覧({ 科目コード, クラス } の配列. クラスがない科目は クラス: null),
 *          修得済みのデータベースにない科目の一覧 }
 * 修得状況が「修得」のものだけを返し, 落単と履修中は含めない.
 * クラスまで区別する(クラス2を修得しても, 同じ科目コードのクラス3は修得済みにしない).
 */
export function getEarnedCourses(records, manualCourses) {
  const earnedCodes = []
  for (const record of records) {
    if (record['修得状況'] !== '修得') {
      continue
    }
    const code = toCodeObject(record)
    if (!earnedCodes.some((c) => isSameCourse(c, code))) {
      earnedCodes.push(code)
    }
  }
  const earnedManual = manualCourses.filter((course) => course['修得状況'] === '修得')
  return {
    修得済み科目コードの一覧: earnedCodes,
    修得済みのデータベースにない科目の一覧: earnedManual,
  }
}

/**
 * 登録者数と得点分布から, 難易度のラベルを返す.
 * 次の条件を上から順に判定し, 最初に当てはまったものを返す.
 * 判定の値は, 設定ファイルの label_thresholds を用いる.
 * 1. 登録者数または得点分布が null, または登録者数が min_students 未満 → データ不足
 * 2. F率が difficult_f_rate 以上 → 高難易度
 * 3. A率(大学院はA+率)が recommend_a_rate 以上, かつF率が recommend_f_rate 以下 → おすすめ
 * 4. いずれにも当てはまらない → なし
 * 得点分布の値はパーセントなので, そのまま率として用いる.
 * 大学院かどうかは, 課程("学部"/"大学院")で判定する.
 */
export function getLabel(config, program, enrolled, distribution) {
  const thresholds = config.label_thresholds
  if (enrolled == null || distribution == null || enrolled < thresholds.min_students) {
    return 'データ不足'
  }
  const fRate = distribution['F'] ?? 0
  const aRate = distribution[program === '大学院' ? 'A+' : 'A'] ?? 0
  if (fRate >= thresholds.difficult_f_rate) {
    return '高難易度'
  }
  if (aRate >= thresholds.recommend_a_rate && fRate <= thresholds.recommend_f_rate) {
    return 'おすすめ'
  }
  return 'なし'
}
