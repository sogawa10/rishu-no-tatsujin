// チャット：授業概要，得点分布とラベル，授業の推薦，科目名の表記ゆれ（機能2・3・5）
import { describe, expect, test } from 'vitest'
import {
  answerChat,
  getCourseListCandidates,
  parseCourseList,
  recommendCourse,
} from '../src/logic/chat.js'
import { loadData } from '../src/logic/courseData.js'
import { GRADUATE, INTELLIGENT, startApp, SYSTEM_DESIGN } from './helpers.js'

const ASK_NAME = '該当する科目を確認できませんでした．科目名を入力してください．'
const titles = ({ 表 }) => 表.map(({ 表題 }) => 表題)
const firstLine = ({ 文 }) => 文.split('\n')[0]

describe('授業概要（機能2）', () => {
  test('概要・基本情報・成績評価基準・教科書を示す', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    const reply = await page.ask('CプログラミングⅠの概要を教えて')
    expect(reply.文).toMatch(/^ＣプログラミングⅠ\n\n【概要】\nC言語は最も普及している/u)
    expect(reply.文).toMatch(/\n\n【教科書】\n高橋　麻奈 『やさしいC』第5版/u)
    expect(reply.表).toMatchObject([
      {
        表題: '基本情報',
        行: [
          ['開講期間', '春'],
          ['開講コマ', '金4・5'],
          ['単位', '2'],
          ['科目区分', '選択・A・Ⅰ・1c'],
          ['授業形態', '面接'],
          ['担当者', '小島　一秀・木村　共孝'],
        ],
      },
      { 表題: '成績評価基準', 列: ['評価項目', '割合', '注意事項'] },
    ])
    expect(reply.表[1].行.map((row) => row.slice(0, 2))).toEqual([
      ['平常点＋授業レポート', '20%'],
      ['中間実技演習', '30%'],
      ['期末実技演習', '50%'],
    ])
    expect(reply.登録ボタン).toBeNull()
  })

  test('教科書がない科目と，集中の科目', async () => {
    const page = await startApp(GRADUATE, 1, '4月')
    const reply = await page.ask('組込みシステム特論の概要は？')
    expect(reply.文).toContain('教科書のデータがありません．')
    const intensive = await page.ask('安全安心実習はどんな授業？')
    expect(intensive.表[0].行).toContainEqual(['開講コマ', '集中'])
  })
})

describe('得点分布とラベル（機能3）', () => {
  test.each([
    [INTELLIGENT, 'CプログラミングIの得点分布を見せて', 79, 'おすすめ', ['A', '50.6%'], 5],
    [INTELLIGENT, '解析学2は難しい？', 83, '高難易度', ['A', '14.5%'], 5],
    [INTELLIGENT, '線形代数学Ⅰの成績は？', 88, null, null, 5],
    [SYSTEM_DESIGN, 'プログラミングC言語Iの得点分布は？', 80, 'おすすめ', ['A', '41.3%'], 5],
    [GRADUATE, '知識情報処理特論の成績は大丈夫？', 25, null, ['A+', '28%'], 7],
    [GRADUATE, 'パターン認識特論は楽単？', 56, '高難易度', null, 7],
  ])('%s「%s」', async (program, question, count, label, firstRow, rows) => {
    const page = await startApp(program, 1, '4月')
    const reply = await page.ask(question)
    expect(reply.文).toContain(`登録者数 ${count}人`)
    expect(titles(reply)).toEqual(['得点分布', '成績評価基準'])
    expect(reply.表[0].ラベル).toBe(label)
    expect(reply.表[0].行.map(([grade]) => grade)).toEqual(
      rows === 5 ? ['A', 'B', 'C', 'D', 'F'] : ['A+', 'A', 'B+', 'B', 'C+', 'C', 'F'],
    )
    if (firstRow) expect(reply.表[0].行[0]).toEqual(firstRow)
  })

  test('クラスごとの登録者数を示す', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    expect((await page.ask('宗教学（１） クラス1の成績は？')).文).toContain('登録者数 126人')
    expect((await page.ask('宗教学（１） クラス2の成績は？')).文).toContain('登録者数 69人')
  })

  test('得点分布がない科目は，その旨と「データ不足」を文で示す', async () => {
    const page = await startApp(GRADUATE, 1, '4月')
    const reply = await page.ask('組込みシステム特論は難しい？')
    expect(reply.文).toBe(
      '組込みシステム特論\n登録者数 8人\n【得点分布】得点分布のデータがありません．\n【ラベル】データ不足',
    )
    expect(titles(reply)).toEqual(['成績評価基準'])
    expect(reply.表[0].行).toHaveLength(3)
  })
})

describe('科目名の聞き取り', () => {
  test('全角・半角，大文字・小文字，数字とローマ数字，空白の違いを区別しない', async () => {
    const page = await startApp(INTELLIGENT, 2, '4月', { finish: false })
    const names = [
      'ＣプログラミングⅠ',
      'CプログラミングⅠ',
      'Cプログラミング1',
      'cプログラミングⅠ',
      'Ｃ プログラミング １',
      'CプログラミングI',
      'ｃ プログラミング ｉ',
    ]
    await page.send(['1年', ...names].join('\n'))
    expect(page.store.records).toEqual([
      { 学年: 1, 学期: '春', 科目コード: 11610090, クラス: null, 修得状況: '修得' },
    ])
    await page.send('以上')
    for (const name of names) {
      expect(firstLine(await page.ask(`${name}の概要は？`))).toBe('ＣプログラミングⅠ')
    }
  })

  test('番号が違う科目名を，短い科目名と取り違えない', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    for (const name of ['1.5', '１．５', '10', 'Ⅳ', ' ＩＸ', 'III2']) {
      const reply = await page.ask(`Cプログラミング${name}の概要は？`)
      expect([name, reply.文, reply.表]).toEqual([name, ASK_NAME, []])
    }
    for (const question of ['Cプログラミング1．概要を教えて', 'Cプログラミング1、成績を教えて']) {
      expect(firstLine(await page.ask(question))).toBe('ＣプログラミングⅠ')
    }
    expect(firstLine(await page.ask('Ｃ プログラミングⅡの概要は？'))).toBe('ＣプログラミングⅡ')
  })

  test('科目名がない・データベースにない場合は聞き返す', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    for (const question of [
      '得点分布を見せて',
      '未登録サンプル特論の概要は？',
      '宗教学（３）の成績は？',
      '架空特論の概要について教えて',
      '架空演習について概要を教えて',
      '成績評価基準についてお願いします',
      '難易度について知りたい',
      '難しさについて知りたい',
    ]) {
      expect([question, (await page.ask(question)).文]).toEqual([question, ASK_NAME])
    }
  })

  test('クラスが複数ある科目は聞き返し，クラスが書かれていれば答える', async () => {
    const page = await startApp(GRADUATE, 1, '4月')
    const options = ['クラス1', 'クラス2', 'クラス3'].map((name) => `大学院特別講義１（${name}）`)
    for (const suffix of ['', ' クラス99', ' クラス1とクラス2']) {
      const reply = await page.ask(`大学院特別講義１${suffix}の概要は？`)
      expect(reply.文).toBe(
        ['該当する候補から科目名とクラスを指定してください．', ...options].join('\n'),
      )
    }
    for (const suffix of [' クラス2', ' ｸﾗｽ２', ' クラス番号：２', '（クラス番号 ： ００２）']) {
      expect(firstLine(await page.ask(`大学院特別講義１${suffix}の概要は？`))).toBe(
        '大学院特別講義１（クラス2）',
      )
    }
  })

  test('正の整数でないクラスは，書き直しを求める', async () => {
    const page = await startApp(GRADUATE, 1, '4月')
    for (const number of [
      '２．５',
      '2e0',
      '2/1',
      '2-3',
      '2〜3',
      '2，5',
      '2 3',
      '+2',
      '0',
      '：abc',
      '２と３',
      '２ や ３',
      '２、３',
    ]) {
      const reply = await page.ask(`大学院特別講義１ クラス${number}の概要は？`)
      expect([number, firstLine(reply), reply.表]).toEqual([
        number,
        'クラス番号は正の整数で1つ指定してください．',
        [],
      ])
    }
  })
})

describe('授業の推薦（機能5）', () => {
  test('科目名と概要から探し，科目名だけをラベル付きで示す', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    const reply = await page.ask('プログラミングを学べる授業は？')
    expect(reply.文).toBe('学びたい内容に合う未修得の科目です．')
    expect(reply.表).toHaveLength(1)
    const [{ 表題, 列, 行, 行のラベル }] = reply.表
    expect([表題, 列]).toEqual(['推薦科目', ['科目名']])
    // 科目名に「プログラミング」を含む科目を，データベースの順に最大5件
    expect(行.flat()).toEqual([
      'ＣプログラミングⅠ',
      'ＣプログラミングⅡ',
      'ＪａｖａプログラミングⅠ',
      'ＪａｖａプログラミングⅡ',
      'ＣプログラミングⅢ',
    ])
    expect(行のラベル).toEqual(['おすすめ', null, null, null, 'データ不足'])
  })

  test('修得済みの科目を除く', async () => {
    const page = await startApp(INTELLIGENT, 2, '4月', { past: ['1年\nCプログラミング1'] })
    const reply = await page.ask('プログラミングを学べる授業は？')
    expect(reply.表[0].行.flat()).toEqual([
      'ＣプログラミングⅡ',
      'ＪａｖａプログラミングⅠ',
      'ＪａｖａプログラミングⅡ',
      'ＣプログラミングⅢ',
      'ＪａｖａプログラミングⅢ',
    ])
  })

  test('同じ科目のクラス違いは1件にまとめる', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    const names = (await page.ask('キリスト教を学べる授業は？')).表[0].行.flat()
    const withoutClass = names.map((name) => name.replace(/（クラス\d+）$/u, ''))
    expect(names.length).toBe(5)
    expect(new Set(withoutClass).size).toBe(5)
  })

  test('概要だけに含まれる言葉でも探す', async () => {
    const page = await startApp(GRADUATE, 1, '4月')
    for (const question of ['対話システムを学べる授業は？', '対話システムの授業はありますか？']) {
      expect((await page.ask(question)).表[0].行).toEqual([['知識情報処理特論']])
    }
  })

  test('見つからない場合と，学びたい内容がない場合', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    expect((await page.ask('中世ヨーロッパ史を学べる授業は？')).文).toBe(
      'その内容に合う未修得の科目が見つかりませんでした．',
    )
    expect((await page.ask('学べる授業はある？')).文).toBe(
      '学びたい内容やキーワードを入力してください．',
    )
  })

  test('科目名と一致する言葉でも，授業を探す聞き方なら推薦する', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    for (const question of [
      '機械学習について学べる授業はある？',
      '機械学習を学べる授業は？',
      '機械学習の授業はありますか？',
    ]) {
      const reply = await page.ask(question)
      expect(titles(reply)).toEqual(['推薦科目'])
      const names = reply.表[0].行.flat()
      expect(names[0]).toBe('機械学習')
      expect(names.length).toBeGreaterThan(1)
    }
  })

  test('授業を探す聞き方でなければ，科目名の科目について答える', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    for (const question of [
      '機械学習の概要を教えて',
      '機械学習について教えて',
      '機械学習では何が学べる？',
      '機械学習はどんな授業？',
    ]) {
      const reply = await page.ask(question)
      expect([firstLine(reply), titles(reply)]).toEqual(['機械学習', ['基本情報', '成績評価基準']])
    }
    expect(titles(await page.ask('機械学習の授業は難しい？'))).toContain('得点分布')
  })
})

describe('挨拶と，種類が分からない質問', () => {
  test('挨拶には，挨拶と質問の例を返す', async () => {
    const page = await startApp(GRADUATE, 1, '4月')
    for (const greeting of [
      'こんにちは',
      'こんばんは',
      'おはよう',
      'おはようございます',
      'はじめまして',
    ]) {
      const reply = await page.ask(`${greeting}！`)
      expect(reply.文).toBe(
        [
          `${greeting}．履修について，以下のような質問ができます．\n`,
          '・計算機アーキテクチャ特論の概要を教えて',
          '・計算機アーキテクチャ特論の得点分布は？',
          '・ネットワークを学べる授業は？',
          '・今年の時間割を組んで',
          '・金曜を空けて',
          '・この時間割で大丈夫？',
          '・修了まであと何単位？',
        ].join('\n'),
      )
    }
  })

  test('挨拶に続く質問には，質問の答えを返す', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    for (const [question, title] of [
      ['こんにちは．時間割を組んで', '追加候補'],
      ['こんばんは、画像処理の概要を教えて', '基本情報'],
      ['はじめまして！ロボットを学べる授業はある？', '推薦科目'],
      ['こんにちは．足りる？', '不足単位表'],
    ]) {
      expect(titles(await page.ask(question))[0]).toBe(title)
    }
  })

  test('質問の例をそのまま送ると，すべて答えが返る', async () => {
    for (const program of [INTELLIGENT, SYSTEM_DESIGN, GRADUATE]) {
      const page = await startApp(program, 1, '4月')
      const examples = (await page.ask('こんにちは')).文.match(/(?<=・).+/gu)
      expect(examples).toHaveLength(7)
      const answers = []
      for (const example of examples) answers.push(titles(await page.ask(example)))
      expect(answers).toEqual([
        ['基本情報', '成績評価基準'],
        ['得点分布', '成績評価基準'],
        ['推薦科目'],
        ['追加候補'],
        ['外す科目', '追加候補'],
        expect.arrayContaining(['不足単位表', '追加候補']),
        ['不足単位表'],
      ])
    }
  })

  test('当てはまらない質問には，質問の例を返す', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    for (const question of [
      'いい天気ですね',
      'データ不足とは？',
      '知識が足りません',
      '資料は足りる？',
      '大丈夫ですか？',
      'メールを確認して',
      '問題ないです',
      '時間割を考えています',
    ]) {
      const reply = await page.ask(question)
      expect([question, reply.表]).toEqual([question, []])
      expect(reply.文).toMatch(/「卒業まであと何単位？」のように質問してください．$/u)
    }
  })
})

// 実DBにない名前の組み合わせは，テスト用の小さなデータベースで確かめる
describe('テスト用データベースでの照合', () => {
  const course = (科目名, 科目コード, クラス = null, values = {}) => ({
    科目名,
    科目コード,
    クラス,
    ...values,
  })
  const key = (科目コード, クラス = null) => ({ 科目コード, クラス })
  const { 設定ファイル: config } = loadData(INTELLIGENT)
  const database = [
    course('情報処理Ⅰ', 101),
    course('プログラミング（基礎）', 102),
    course('プログラミング', 103),
    course('画像処理（応用）', 104, 2),
    course('宗教学（１）', 105),
    course('宗教学（２）', 106),
    course('研究演習', 107, 1),
    course('研究演習', 107, 2),
    course('Data', 108),
    course('Data Science', 109),
    course('English Seminar', 110, 1),
    course('English Seminar', 110, 2),
  ]
  const parse = (lines, catalog = database) => {
    const result = parseCourseList(catalog, ['1年春学期', ...lines].join('\n'))
    return [
      result.見つかった科目の科目コードの一覧,
      result.見つからなかった科目名の一覧,
      result.クラスを選ぶ必要がある科目名の一覧,
    ]
  }
  const ask = (catalog, question) =>
    answerChat(
      catalog,
      config,
      '学部',
      true,
      question,
      { 現在の学年: 1, 現在の時期: '4月' },
      [],
      [],
    )
  const recommend = (catalog, text, records = []) =>
    recommendCourse(catalog, config, '学部', text, records).map(({ 科目コード, クラス }) =>
      key(科目コード, クラス),
    )

  test('科目の一覧：改行の種類，空の行，行の前後の空白を吸収する', () => {
    const input =
      ' ２ 年　秋 学期 \r\n 情報　処理 I\r\n\r\n画像処理　\nﾌﾟﾛｸﾞﾗﾐﾝｸﾞ(基礎) \n　\n画像処理\n'
    expect(parseCourseList(database, input)).toEqual({
      学年: 2,
      学期: '秋',
      見つかった科目の科目コードの一覧: [key(101), key(104, 2), key(102), key(104, 2)],
      見つからなかった科目名の一覧: [],
      クラスを選ぶ必要がある科目名の一覧: [],
    })
    expect(parse([' ', '　'])).toEqual([[], [], []])
    expect(parse(['情報処理Ⅰ'], [])).toEqual([[], ['情報処理Ⅰ'], []])
    expect(parse(['情報処理1', '情報処理1.5'])).toEqual([[key(101)], ['情報処理1.5'], []])
  })

  test('科目の一覧：1行目が読めなければ科目を読み取らない', () => {
    for (const heading of [
      '',
      '0年春学期',
      '5年秋学期',
      '5年',
      '秋学期',
      '1年春学期の科目',
      '年',
    ]) {
      expect(parseCourseList(database, `${heading}\n情報処理Ⅰ`)).toEqual({
        学年: null,
        学期: null,
        見つかった科目の科目コードの一覧: [],
        見つからなかった科目名の一覧: [],
        クラスを選ぶ必要がある科目名の一覧: [],
      })
    }
  })

  test('科目の一覧：括弧を除いた名前でも探し，同じ表記の科目を優先する', () => {
    expect(parse(['プログラミング'])).toEqual([[key(103)], [], []])
    expect(parse(['宗教学', '宗教学(2)', '宗教学（３）'])).toEqual([
      [key(106)],
      ['宗教学（３）'],
      ['宗教学'],
    ])
  })

  test('科目の一覧：1行を1科目とし，空白やコンマでは区切らない', () => {
    const lines = ['Data,Science', 'Data 情報処理Ⅰ', 'Data', 'Science', '研究演習、Data']
    expect(parse(lines)).toEqual([[key(108)], lines.filter((line) => line !== 'Data'), []])
    expect(parse(['Ｄａｔａ　Science', 'English　 Seminar', '架空　科目Ｂ クラス2'])).toEqual([
      [key(109)],
      ['架空　科目Ｂ クラス2'],
      ['English　 Seminar'],
    ])
  })

  test('科目の一覧：クラスの番号を読み取る', () => {
    expect(
      parse([
        'English　Seminar クラス ２',
        '研究演習 クラス',
        '研究演習 クラス9',
        '研究演習 クラス1.5',
      ]),
    ).toEqual([[key(110, 2)], [], ['研究演習', '研究演習', '研究演習']])
  })

  test('同じ名前の科目が複数あれば，選ばずに聞き返す', () => {
    const catalog = [...database, course('情報処理Ⅰ', 202)]
    expect(parse(['情報処理I'], catalog)).toEqual([[], [], ['情報処理I']])
    const similar = [course('Ｃ言語Ⅰ', 101), course('c言語１', 102)]
    expect(ask(similar, 'C言語Iの概要は？').文).toContain('Ｃ言語Ⅰ\nc言語１')
    expect(getCourseListCandidates(similar, 'C言語I')).toEqual(similar)
    const two = [course('画像処理', 101), course('信号処理', 102)]
    expect(ask(two, '画像処理と信号処理の概要は？').文).toContain('画像処理\n信号処理')
  })

  test('質問の中で最も長く一致した科目名を選ぶ', () => {
    const catalog = [
      course('演習', 900),
      course('演習Ⅰ', 901),
      course('演習Ⅱ', 902),
      course('演習Ⅳ（応用）', 904),
      course('演習１０', 910),
      course('C言語', 101),
      course('Ｃ言語プログラミング（応用）', 102),
      course('画像処理（応用）', 103),
      course('画像処理', 104),
    ]
    for (const [name, expected] of [
      ['演習 1', '演習Ⅰ'],
      ['演習 ｉｉ', '演習Ⅱ'],
      ['演習 4', '演習Ⅳ（応用）'],
      ['演習 X', '演習１０'],
      ['Ｃ 言語プログラミング', 'Ｃ言語プログラミング（応用）'],
      ['C言語プログラミング(応用)', 'Ｃ言語プログラミング（応用）'],
      ['画像処理', '画像処理'],
    ]) {
      expect(firstLine(ask(catalog, `${name}の概要は？`))).toBe(expected)
    }
    expect(ask(catalog, '演習１１の概要は？').文).toBe(ASK_NAME)
  })

  test('英単語の一部や，続きの英数字を番号と取り違えない', () => {
    const catalog = [
      course('Civil Engineering', 901),
      course('I am a Scientist', 902),
      course('JavaⅠ', 903),
      course('AI機械学習2（演習）', 904),
      course('量子情報', 905),
    ]
    for (const [name, code] of [
      ['ＣＩＶＩＬ engineering', 901],
      ['i am a scientist', 902],
      ['java 1', 903],
    ]) {
      expect(getCourseListCandidates(catalog, name)[0]?.科目コード).toBe(code)
    }
    expect(getCourseListCandidates(catalog, '1 am a Scientist')).toEqual([])
    expect(getCourseListCandidates(catalog, 'C1v1l Engineering')).toEqual([])
    for (const name of ['XAI機械学習2', 'AI機械学習20', '量子情報3', '量子情報Ⅳ']) {
      expect(ask(catalog, `${name}の概要は？`).文).toBe(ASK_NAME)
    }
    expect(firstLine(ask(catalog, 'XAI機械学習2ではなく，ＡＩ機械学習２の概要は？'))).toBe(
      'AI機械学習2（演習）',
    )
  })

  test('クラスが1つだけの科目でも，正しくないクラス番号は聞き返す', () => {
    const catalog = [course('研究演習', 101, 2)]
    for (const number of ['2.0', 'A', '-2', '9007199254740993']) {
      expect(ask(catalog, `研究演習 クラス${number}の概要は？`).文).toContain(
        'クラス番号は正の整数',
      )
    }
    expect(titles(ask(catalog, '研究演習のクラスの概要は？'))[0]).toBe('基本情報')
  })

  test('概要・評価基準・開講コマの値がない科目も示せる', () => {
    const catalog = [
      course('画像処理', 101, null, {
        概要: '1行目\n\n2行目',
        開講コマ: [
          ['火', [1, 2]],
          ['木', [3]],
        ],
        成績評価基準: [{ item: '演習', weight: null, note: null }],
        テキスト: ['教科書A', '教科書B'],
      }),
      course('空の科目', 102),
    ]
    const reply = ask(catalog, '画像処理の概要を教えて')
    expect(reply.文).toBe('画像処理\n\n【概要】\n1行目\n\n2行目\n\n【教科書】\n教科書A\n教科書B')
    expect(reply.表[0].行).toContainEqual(['開講コマ', '火1・2，木3'])
    expect(reply.表[1].行).toEqual([['演習', '－', '']])
    const empty = ask(catalog, '空の科目の概要は？')
    expect(empty.文).toContain('概要のデータがありません．')
    expect(empty.表[0].行.every(([, value]) => value === '－')).toBe(true)
    expect(ask(catalog, '空の科目の得点分布は？').文).not.toContain('登録者数')
  })

  test('0％・0人と，データがない場合を区別する', () => {
    const catalog = [
      course('科目Ａ', 101, null, { 登録者数: 30, 得点分布: { A: 100, B: 0, F: null } }),
      course('科目Ｂ', 102, null, { 登録者数: 0, 得点分布: null }),
    ]
    expect(ask(catalog, '科目Ａの得点分布は？').表[0].行).toEqual([
      ['A', '100%'],
      ['B', '0%'],
      ['C', '－'],
      ['D', '－'],
      ['F', '－'],
    ])
    expect(ask(catalog, '科目Ｂの得点分布は？').文).toContain('登録者数 0人')
  })

  test('ラベルの判定条件の境目', () => {
    const label = (登録者数, A, F) =>
      ask([course('科目', 101, null, { 登録者数, 得点分布: { A, F } })], '科目の得点分布は？').表[0]
        .ラベル
    expect(label(19, 90, 0)).toBe('データ不足')
    expect(label(20, 30, 10)).toBe('おすすめ')
    expect(label(20, 29.9, 10)).toBeNull()
    expect(label(20, 30, 10.1)).toBeNull()
    expect(label(20, 60, 24.9)).toBeNull()
    expect(label(20, 60, 25)).toBe('高難易度')
  })

  test('推薦は，一致した言葉の数，科目名の一致，データベースの順に並べる', () => {
    const catalog = [
      course('概要照合', 102, null, { 概要: '画像と学習を扱う' }),
      course('画像解析', 103, null, { 概要: '画像と学習を扱う' }),
      course('画像学習', 104),
      course('基礎講義', 101, null, { 概要: '画像，学習，信号を扱う' }),
      course('信号演習', 105),
    ]
    const expected = [101, 103, 104, 102, 105].map((code) => key(code))
    expect(recommend(catalog, '画像 学習 信号')).toEqual(expected)
    // 同じ言葉を繰り返しても，一致した数は増えない
    expect(recommend([course('機械学習', 1), course('画像解析', 2)], '機械学習 画像 画像')).toEqual(
      [key(1), key(2)],
    )
  })

  test('推薦の言葉を区切り，概要の中の改行や表記ゆれを吸収する', () => {
    const catalog = [
      course('講義A', 101, null, { 概要: 'Ｃ＋＋と機械\n学習を扱う' }),
      course('講義B', 102, null, { 概要: 'データ分析を扱う' }),
      course('講義C', 103, null, { 概要: '信号処理を扱う' }),
      course('講義D', 104, null, { 概要: '画像　処理を扱う' }),
      course('講義E', 105, null, { 概要: '信号と処理' }),
    ]
    const query = 'C++や機械学習，　データ分析、信号処理･画像処理 と　無関係'
    expect(recommend(catalog, query)).toEqual([key(101), key(102), key(103), key(104)])
    expect(recommend(catalog, '　， 、・とや\n')).toEqual([])
    for (const question of [
      '信号処理やデータ分析について学べる授業は？',
      '知識が足りないけど信号処理 データ分析を学べる授業はある？',
      '数学が苦手だけれども、データ分析や信号処理の授業はありますか？',
    ]) {
      expect(ask(catalog, question).表[0].行).toEqual([['講義B'], ['講義C']])
    }
  })

  test('「成績分析」のように，表示項目に似た内容でも推薦する', () => {
    const catalog = [course('応用演習', 101, null, { 概要: '成績分析，得点分布の可視化' })]
    for (const question of ['成績分析について教えて', '得点分布について学べる授業はある？']) {
      expect(ask(catalog, question).表[0].行).toEqual([['応用演習']])
    }
  })

  test('推薦でも，科目番号の小数を整数と取り違えない', () => {
    const catalog = [
      course('ＣプログラミングⅠ', 101),
      course('演習', 102, null, { 概要: 'Cプログラミング１．５の資料を読む．' }),
      course('実習', 103, null, { 概要: 'Cプログラミング１．概要と資料を読む．' }),
    ]
    expect(recommend(catalog, 'Cプログラミング1')).toEqual([key(101), key(103)])
    expect(recommend(catalog, 'Cプログラミング1.5')).toEqual([key(102)])
  })

  test('推薦は，修得した科目をクラス違いも除いてから，クラス違いをまとめて5件に絞る', () => {
    const catalog = [
      course('演習A', 101, 1),
      course('演習A', 101, 2),
      course('演習A', 101, 3),
      ...[201, 202, 203, 204, 205].map((code) => course('演習B', code)),
    ]
    const rest = [key(201), key(202), key(203), key(204)]
    expect(recommend(catalog, '演習')).toEqual([key(101, 1), ...rest])
    const records = [
      { ...key(101, 2), 修得状況: '落単' },
      { ...key(201), 修得状況: '履修中' },
    ]
    expect(recommend(catalog, '演習', records)).toEqual([key(101, 1), ...rest])
    const earned = [...records, { ...key(101, 1), 修得状況: '修得' }]
    expect(recommend(catalog, '演習', earned)).toEqual([...rest, key(205)])
  })
})
