// 時間割エリア：科目の登録・取り外し，登録できない理由，登録単位数の上限（機能1）
import { describe, expect, test } from 'vitest'
import { GRADUATE, INTELLIGENT, startApp, SYSTEM_DESIGN } from './helpers.js'

const elective = (科目名, 単位 = 2) => ({ 科目名, 単位, 科目区分1: '選択' })
const intensive = (科目名, 単位 = 2) => ({ ...elective(科目名, 単位), 開講曜日: '集中' })

describe('時間割の表示', () => {
  test('曜日と講時のマスに置き，連続する講時は1マスにまとめる', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    expect(page.cells().sort()).toEqual(
      [
        '月3 情報工学概論Ⅰ',
        '火2 解析学Ⅰ',
        '水2 コンピュータネットワーク',
        '金3 線形代数学Ⅰ',
        '金4-5 ＣプログラミングⅠ',
      ].sort(),
    )
    expect(page.credits()).toBe('登録単位数 9／30')
    // 6曜日×7講時から，埋まっている6コマを除く
    expect(page.wrapper.findAll('.timetable-empty')).toHaveLength(36)

    await page.tab('秋').trigger('click')
    expect(page.cells()).toContain('金4-5 ＣプログラミングⅡ')
    expect(page.credits()).toBe('登録単位数 8／30')
  })

  test('科目名・科目区分・単位を示し，必修と選択を分ける', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    const read = (name) => {
      const cell = page.wrapper
        .findAll('.timetable-course')
        .find((item) => item.find('.timetable-course-name').text() === name)
      return [
        cell.attributes('data-type'),
        cell.find('.timetable-course-category').text(),
        cell.find('.timetable-course-meta > span').text(),
      ]
    }
    expect(read('情報工学概論Ⅰ')).toEqual(['required', '必修', '1単位'])
    expect(read('ＣプログラミングⅠ')).toEqual(['elective', '選択 A・Ⅰ・1c', '2単位'])
  })

  test('9月は秋学期を表示し，春学期のタブを押せない', async () => {
    const page = await startApp(INTELLIGENT, 2, '9月')
    expect(page.tab('春').element.disabled).toBe(true)
    expect(page.tab('秋').attributes('aria-pressed')).toBe('true')
    expect(page.cells()).toContain('木3-5 情報工学実験Ⅰ')
  })

  test('大学院では登録単位数を表示せず，上限もない', async () => {
    const page = await startApp(GRADUATE, 1, '4月')
    expect(page.credits()).toBeNull()
    for (let i = 1; i <= 16; i++) {
      expect(await page.addManual(null, null, intensive(`科目${i}`))).toBeNull()
    }
    expect(page.intensive()).toHaveLength(16)
  })
})

describe('空きコマの科目一覧', () => {
  test('そのコマに開講される科目を，区分・単位・ラベル付きで示す', async () => {
    const page = await startApp(INTELLIGENT, 3, '4月')
    await page.openSlot('木', 1)
    expect(page.dialog().find('h2').text()).toBe('木曜1講時（春学期）')
    expect(page.slotCourses()).toEqual([
      { 科目: '情報メディア実習', 区分: '選択 A・Ⅰ・2', 単位: '1単位', ラベル: 'おすすめ' },
      { 科目: '不規則信号論', 区分: '選択 A・Ⅰ・2', 単位: '2単位', ラベル: null },
    ])
    await page.button('閉じる').trigger('click')

    await page.tab('秋').trigger('click')
    await page.openSlot('水', 1)
    expect(page.slotCourses().map(({ 科目, ラベル }) => [科目, ラベル])).toEqual([
      ['数値解析', '高難易度'],
      ['情報通信ネットワーク実習', 'データ不足'],
    ])
  })

  test('配当年次が現在の学年より上の科目は示さない（大学院は絞り込まない）', async () => {
    const page = await startApp(INTELLIGENT, 2, '4月')
    await page.openSlot('木', 1)
    expect(page.slotCourses().map(({ 科目 }) => 科目)).toEqual(['情報メディア実習'])

    const graduate = await startApp(GRADUATE, 1, '4月')
    await graduate.openSlot('水', 4)
    expect(graduate.slotCourses().map(({ 科目 }) => 科目)).toEqual([
      'パターン認識特論',
      'リスクマネジメント',
    ])
  })

  test('修得済みと登録済みの科目は示さず，落単した科目は示す', async () => {
    const page = await startApp(INTELLIGENT, 2, '4月', {
      past: ['1年春学期\n情報メディア実習'],
    })
    await page.openSlot('木', 1)
    expect(page.slotCourses()).toEqual([])
    expect(page.dialog().text()).toContain('登録できる科目はありません．')
    await page.button('閉じる').trigger('click')

    expect(await page.add('木', 2, '画像処理')).toBeNull()
    await page.advance(['画像処理'])
    await page.advance()
    expect(page.meta()[1]).toBe('3年 4月 時点')
    await page.openSlot('木', 2)
    expect(page.slotCourses().map(({ 科目 }) => 科目)).toEqual(['画像処理', '技術英語Ⅰ'])
  })

  test('「集中・インターネット」欄は，集中とインターネットの科目だけをクラス付きで示す', async () => {
    const page = await startApp(INTELLIGENT, 4, '4月')
    await page.openIntensive()
    const names = page.slotCourses().map(({ 科目 }) => 科目)
    expect(names).toContain('卒業論文Ⅰ（クラス14）')
    expect(names).toContain('建学の精神とキリスト教（クラス501）')
    // 秋学期の科目と，コマのある科目は示さない
    expect(names).not.toContain('建学の精神とキリスト教（クラス505）')
    expect(names).not.toContain('ロボティクス')
    expect(await page.addFromList('卒業論文Ⅰ（クラス14）')).toBeNull()
    expect(page.intensive()).toEqual(['卒業論文Ⅰ'])
    // 必修 2/11
    expect(page.shortage()).toBe(126)
  })

  test('登録済み・修得済みの科目は，別のクラスも示さない', async () => {
    const page = await startApp(INTELLIGENT, 4, '4月', {
      past: ['1年\n建学の精神とキリスト教 クラス505'],
    })
    const names = async () => {
      await page.openIntensive()
      const found = page.slotCourses().map(({ 科目 }) => 科目)
      await page.button('閉じる').trigger('click')
      return found
    }
    expect((await names()).filter((name) => name.startsWith('建学の精神'))).toEqual([])
    expect((await names()).filter((name) => name.startsWith('卒業論文Ⅰ')).length).toBe(6)
    expect(await page.add(null, null, '卒業論文Ⅰ（クラス14）')).toBeNull()
    expect((await names()).filter((name) => name.startsWith('卒業論文Ⅰ'))).toEqual([])
    // 削除すると，別のクラスを選び直せる
    await page.remove('卒業論文Ⅰ')
    expect((await names()).filter((name) => name.startsWith('卒業論文Ⅰ')).length).toBe(6)
  })
})

describe('科目の登録と取り外し', () => {
  test('登録・取り外しが，マス・登録単位数・ヘッダーに反映される', async () => {
    const page = await startApp(INTELLIGENT, 2, '4月')
    expect([page.shortage(), page.credits()]).toEqual([110, '登録単位数 8／30'])
    expect(await page.add('木', 2, '画像処理')).toBeNull()
    expect(page.dialog().exists()).toBe(false)
    expect(page.cells()).toContain('木2 画像処理')
    expect([page.shortage(), page.credits()]).toEqual([108, '登録単位数 10／30'])
    await page.remove('画像処理')
    expect(page.cells()).not.toContain('木2 画像処理')
    expect([page.shortage(), page.credits()]).toEqual([110, '登録単位数 8／30'])
  })

  test('データベースにない科目を，選んだコマに登録して外す', async () => {
    const page = await startApp(SYSTEM_DESIGN, 1, '4月')
    await page.openSlot('土', 7)
    await page.button('データベースにない科目を登録').trigger('click')
    expect(page.dialog().text()).toContain('開講：土曜7講時')
    await page.button('閉じる').trigger('click')

    const values = { ...elective('英語セミナー１', 1), 科目区分2: 'B', 科目区分3: 'Ⅰ' }
    expect(await page.addManual('土', 7, values)).toBeNull()
    expect(page.cells()).toContain('土7 英語セミナー１')
    expect(page.shortage()).toBe(117)
    await page.remove('英語セミナー１')
    expect(page.shortage()).toBe(118)
  })

  test('「集中・インターネット」欄のデータベースにない科目は，開講曜日も選ぶ', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    await page.openIntensive()
    await page.button('データベースにない科目を登録').trigger('click')
    await page.fillManualForm(page.dialog().find('.manual-form'), elective('海外研修'))
    expect(page.button('登録').element.disabled).toBe(true)
    await page.button('閉じる').trigger('click')
    expect(
      await page.addManual(null, null, { ...elective('海外研修'), 開講曜日: 'インターネット' }),
    ).toBeNull()
    expect(page.intensive()).toEqual(['海外研修'])
    expect(page.store.manualCourses).toMatchObject([
      { 開講曜日: ['インターネット'], 開講講時: null, 修得状況: '履修中' },
    ])
  })
})

describe('登録できない理由', () => {
  test('同じコマに登録済み：2コマ続きの科目の，もう1コマに科目がある', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    await page.remove('ＣプログラミングⅠ')
    expect(await page.addManual('金', 5, elective('科目Ａ'))).toBeNull()
    expect(await page.add('金', 4, 'ＣプログラミングⅠ')).toBe(
      'ＣプログラミングⅠは登録できません：同じコマに登録済み',
    )
    expect(page.cells()).not.toContain('金4-5 ＣプログラミングⅠ')
  })

  test('登録済み：同じ学期に，同じ名前のデータベースにない科目がある', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    expect(await page.addManual('土', 1, elective('科目Ａ'))).toBeNull()
    expect(await page.addManual('土', 2, elective('科目Ａ'))).toBe(
      '科目Ａは登録できません：登録済み',
    )
    // 別の学期なら登録できる
    await page.tab('秋').trigger('click')
    expect(await page.addManual('土', 1, elective('科目Ａ'))).toBeNull()
  })

  // 画面からは選べない組み合わせなので，storeの関数で確かめる
  test('修得済み・登録済み・変更できない学期', async () => {
    const page = await startApp(INTELLIGENT, 2, '9月', { past: ['1年春学期\n情報工学概論Ⅰ'] })
    const { store } = page
    expect(store.addCourse('秋', { 科目コード: 11610003, クラス: null })).toBe('修得済み')
    expect(store.addCourse('秋', { 科目コード: 11610020, クラス: null })).toBe('登録済み')
    expect(store.addCourse('春', { 科目コード: 11610162, クラス: null })).toBe('変更できない学期')
    expect(store.addCourse('秋', { 科目コード: 1, クラス: null })).toBeNull()
  })

  test('修得済み・登録済み：クラスが違っても，同じ科目は1つまで', async () => {
    const { store } = await startApp(INTELLIGENT, 4, '4月', {
      past: ['1年\n建学の精神とキリスト教 クラス505'],
    })
    expect(store.addCourse('春', { 科目コード: 16001000, クラス: 501 })).toBe('修得済み')
    // 内容がクラスごとに違う科目も，学期をまたいで1つまで
    expect(store.addCourse('春', { 科目コード: 16000026, クラス: 1 })).toBe('できる')
    expect(store.addCourse('秋', { 科目コード: 16000026, クラス: 11 })).toBe('登録済み')
  })

  test('落単した科目は，別のクラスでも登録し直せる', async () => {
    const page = await startApp(INTELLIGENT, 2, '4月')
    expect(page.store.addCourse('春', { 科目コード: 16001000, クラス: 501 })).toBe('できる')
    await page.advance(['建学の精神とキリスト教（クラス501）'])
    expect(page.store.addCourse('秋', { 科目コード: 16001000, クラス: 505 })).toBe('できる')
  })

  test('上限超過：1学期30単位', async () => {
    const page = await startApp(INTELLIGENT, 4, '4月')
    for (let i = 1; i <= 15; i++) await page.addManual(null, null, intensive(`科目${i}`))
    expect(page.credits()).toBe('登録単位数 30／30')
    expect(await page.addManual(null, null, intensive('科目16', 1))).toBe(
      '科目16は登録できません：上限超過',
    )
    expect(await page.add('月', 1, 'ソフトウェア工学')).toBe(
      'ソフトウェア工学は登録できません：上限超過',
    )
    // 秋学期の上限は，48－30＝18単位になる
    await page.tab('秋').trigger('click')
    expect(page.credits()).toBe('登録単位数 0／18 ※ 最低2単位に満たない')
    for (let i = 1; i <= 9; i++) await page.addManual(null, null, intensive(`科目${i}`))
    expect(page.credits()).toBe('登録単位数 18／18')
    expect(await page.addManual(null, null, intensive('科目10', 1))).toContain('上限超過')
  })

  test('上限超過：先に秋学期を登録しても，年間48単位を超えない', async () => {
    const page = await startApp(INTELLIGENT, 4, '4月')
    await page.tab('秋').trigger('click')
    for (let i = 1; i <= 15; i++) await page.addManual(null, null, intensive(`科目${i}`))
    await page.tab('春').trigger('click')
    for (let i = 1; i <= 9; i++) {
      expect(await page.addManual(null, null, intensive(`科目${i}`))).toBeNull()
    }
    expect(await page.addManual(null, null, intensive('科目10', 1))).toContain('上限超過')
  })

  test('最低2単位に満たない間は，その旨を示す', async () => {
    const page = await startApp(INTELLIGENT, 4, '4月')
    expect(page.credits()).toBe('登録単位数 0／30 ※ 最低2単位に満たない')
    await page.addManual('月', 1, elective('科目Ａ', 1))
    expect(page.credits()).toBe('登録単位数 1／30 ※ 最低2単位に満たない')
    await page.addManual('月', 2, elective('科目Ｂ', 1))
    expect(page.credits()).toBe('登録単位数 2／30')
  })
})
