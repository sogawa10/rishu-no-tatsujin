// データベース（仕様書4章）と設定ファイル（仕様書5章）の内容
import { describe, expect, test } from 'vitest'
import { loadData } from '../src/logic/courseData.js'
import { getCourseListCandidates } from '../src/logic/chat.js'
import { getCategoryOptions, getShortage } from '../src/logic/credits.js'
import { GRADUATE, INTELLIGENT, PROGRAMS, SYSTEM_DESIGN } from './helpers.js'

const COMMON_KEYS = [
  '科目コード',
  'クラス',
  '科目名',
  '単位',
  '科目区分1',
  '科目区分2',
  '授業形態',
  '開講期間',
  '開講コマ',
  '担当者',
  '概要',
  '成績評価基準',
  'テキスト',
  '登録者数',
  '得点分布',
  '評点平均値',
]
const UNDERGRADUATE_KEYS = [...COMMON_KEYS, '配当年次', '科目区分3', '科目区分4']
const GRADES = {
  学部: ['A', 'B', 'C', 'D', 'F', '他'],
  大学院: ['A+', 'A', 'B+', 'B', 'C+', 'C', 'F', '他'],
}

const isText = (value) => typeof value === 'string' && value.trim() !== ''
const isTextOrNull = (value) => value === null || isText(value)
const isCountOrNull = (value) => value === null || (Number.isInteger(value) && value >= 0)
const isSlot = ([day, periods]) =>
  ['集中', 'インターネット'].includes(day)
    ? periods === null
    : ['月', '火', '水', '木', '金', '土'].includes(day) &&
      Array.isArray(periods) &&
      periods.length > 0 &&
      periods.every((period) => Number.isInteger(period) && period >= 1 && period <= 7)

// 仕様書4章の型に合わない属性の一覧
function findInvalidKeys(course, program) {
  const checks = {
    科目コード: Number.isInteger,
    クラス: (value) => value === null || (Number.isInteger(value) && value > 0),
    科目名: isText,
    単位: (value) => [1, 2].includes(value),
    科目区分1: (value) => ['必修', '選択'].includes(value),
    授業形態: (value) => ['面接', '遠隔'].includes(value),
    開講期間: (value) => ['春', '秋'].includes(value),
    開講コマ: (value) => Array.isArray(value) && value.length > 0 && value.every(isSlot),
    担当者: (value) => Array.isArray(value) && value.length > 0 && value.every(isText),
    概要: isText,
    成績評価基準: (value) =>
      Array.isArray(value) &&
      value.every(
        ({ item, weight, note }) =>
          isText(item) && (weight === null || typeof weight === 'number') && isTextOrNull(note),
      ),
    テキスト: (value) => value === null || (Array.isArray(value) && value.every(isText)),
    登録者数: isCountOrNull,
    得点分布: (value) =>
      value === null ||
      (Object.keys(value).join() === GRADES[program].join() &&
        Math.abs(Object.values(value).reduce((sum, rate) => sum + rate, 0) - 100) < 0.5),
    評点平均値: (value) => value === null || (value >= 0 && value <= 4.5),
    ...(program === '学部'
      ? { 配当年次: (value) => [1, 2, 3, 4].includes(value) }
      : { 備考: isTextOrNull }),
  }
  return Object.keys(checks).filter((key) => !checks[key](course[key]))
}

describe.each(PROGRAMS)('%s のデータベース', (program) => {
  const { データベース: database, 設定ファイル: config, 課程, 配当年次の有無 } = loadData(program)

  test('属性の名前・型・値が仕様書4章に合う', () => {
    const keys = 課程 === '学部' ? UNDERGRADUATE_KEYS : [...COMMON_KEYS, '備考']
    const invalid = database.flatMap((course) => {
      const names = [
        ...findInvalidKeys(course, 課程),
        ...keys.filter((key) => !(key in course)),
        ...Object.keys(course).filter((key) => !keys.includes(key)),
      ]
      return names.length ? [`${course.科目コード} ${course.科目名}：${names.join('，')}`] : []
    })
    expect(invalid).toEqual([])
  })

  test('科目コードとクラスの組が重複しない', () => {
    const keys = database.map(({ 科目コード, クラス }) => `${科目コード}-${クラス}`)
    expect(keys.filter((key, i) => keys.indexOf(key) !== i)).toEqual([])
  })

  test('科目区分が設定ファイルの区分にある', () => {
    const options = getCategoryOptions(config)
    const invalid = database.filter((course) =>
      ['科目区分1', '科目区分2', '科目区分3', '科目区分4'].some((key) => {
        if (課程 === '大学院' && key === '科目区分2') {
          return !['情報分野', '知能分野', '専攻共通特殊講義'].includes(course[key])
        }
        return course[key] != null && !options[key].includes(course[key])
      }),
    )
    expect(invalid.map(({ 科目名 }) => 科目名)).toEqual([])
  })

  test('表記ゆれをそろえても，別の科目名と区別できる', () => {
    for (const name of new Set(database.map(({ 科目名 }) => 科目名))) {
      const found = getCourseListCandidates(database, name).map(({ 科目名 }) => 科目名)
      expect(new Set(found)).toEqual(new Set([name]))
    }
  })

  test('課程と配当年次の有無が決まる', () => {
    expect([課程, 配当年次の有無]).toEqual(
      program === GRADUATE ? ['大学院', false] : ['学部', true],
    )
  })
})

test('同志社科目は学部の2学科だけに含まれる', () => {
  const count = (program) =>
    loadData(program).データベース.filter(({ 科目区分4 }) => 科目区分4 === '同志社科目').length
  expect(count(INTELLIGENT)).toBeGreaterThan(0)
  expect(count(SYSTEM_DESIGN)).toBe(count(INTELLIGENT))
  expect(count(GRADUATE)).toBe(0)
})

// 仕様書5章の卒業・修了必要単位数表を書き写したもの
const REQUIREMENTS = {
  [INTELLIGENT]: {
    必修: 11,
    選択: 117,
    '選択・A': 86,
    '選択・A・Ⅰ': 77,
    '選択・A・Ⅰ・1a': 2,
    '選択・A・Ⅰ・1b': 4,
    '選択・A・Ⅰ・1c': 4,
    '選択・A・Ⅰ・1d': 10,
    '選択・A・Ⅰ・2': null,
    '選択・A・Ⅱ': null,
    '選択・B': 22,
    '選択・B・Ⅰ': 8,
    '選択・B・Ⅱ': 4,
    '選択・B・Ⅲ': 10,
    '選択・B・Ⅲ・同志社科目': 2,
    '選択・C': null,
    合計: 128,
  },
  [SYSTEM_DESIGN]: {
    必修: 44,
    選択: 84,
    '選択・A': 54,
    '選択・A・Ⅰ': null,
    '選択・A・Ⅰ・1a': 2,
    '選択・A・Ⅰ・1b': 2,
    '選択・A・Ⅰ・2': 40,
    '選択・A・Ⅱ': null,
    '選択・B': 22,
    '選択・B・Ⅰ': 8,
    '選択・B・Ⅱ': 4,
    '選択・B・Ⅲ': 10,
    '選択・B・Ⅲ・同志社科目': 2,
    '選択・C': null,
    合計: 128,
  },
  [GRADUATE]: { 必修: 8, 選択: null, 合計: 30 },
}

describe.each(PROGRAMS)('%s の設定ファイル', (program) => {
  const { データベース, 設定ファイル: config } = loadData(program)

  test('必要単位数が，仕様書5章の表と同じ区分・順・値になる', () => {
    const { 不足単位表 } = getShortage(データベース, config, [], [])
    expect(不足単位表.map(({ 区分, min_credits }) => [区分, min_credits])).toEqual(
      Object.entries(REQUIREMENTS[program]),
    )
  })

  test('登録上限とラベル判定の値が仕様書どおり', () => {
    const { annual_credit_cap, term_credit_cap, term_credit_min, label_thresholds } = config
    expect(config.program).toBe(program)
    expect([annual_credit_cap, term_credit_cap, term_credit_min]).toEqual(
      program === GRADUATE ? [null, null, null] : [48, 30, 2],
    )
    expect(label_thresholds).toEqual({
      min_students: 20,
      difficult_f_rate: 25,
      recommend_a_rate: 30,
      recommend_f_rate: 10,
    })
  })
})

test('登録必須の区分は，インテリジェント情報工学科の1b・1c・1dだけ', () => {
  const mustRegister = (node) => [
    ...(node.must_register ? [node.id] : []),
    ...(node.children ?? []).flatMap(mustRegister),
  ]
  const ids = PROGRAMS.map((program) => mustRegister(loadData(program).設定ファイル.requirements))
  expect(ids).toEqual([['1b', '1c', '1d'], [], []])
})
