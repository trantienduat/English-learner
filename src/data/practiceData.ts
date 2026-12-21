import type { LearningLevel } from './curriculum';

export interface SpeakingSentence {
  id: string;
  level: LearningLevel;
  topic: string;
  english: string;
  ipa: string;
  vietnamese: string;
  tipVi: string;
}

export interface StoryLine {
  speaker: string;
  en: string;
  vi: string;
}

export interface StoryQuestion {
  promptVi: string;
  options: string[];
  answer: string;
}

export interface MiniStory {
  id: string;
  title: string;
  level: LearningLevel;
  xpReward: number;
  lines: StoryLine[];
  questions: StoryQuestion[];
}

export interface GrammarExample {
  en: string;
  vi: string;
  highlight: string;
}

export interface GrammarQuestion {
  sentence: string;
  options: string[];
  answer: string;
  explainVi: string;
}

export interface GrammarTopic {
  id: string;
  number: string;
  title: string;
  shortDesc: string;
  level: LearningLevel;
  formula: string;
  tipVi: string;
  xpReward: number;
  examples: GrammarExample[];
  questions: GrammarQuestion[];
}

export const SPEAKING_SENTENCES: SpeakingSentence[] = [
  {
    id: 'spk-1',
    level: 'A0',
    topic: 'Chào hỏi',
    english: 'Hello, nice to meet you.',
    ipa: '/həˈloʊ naɪs tuː miːt juː/',
    vietnamese: 'Xin chào, rất vui được gặp bạn.',
    tipVi: 'Đọc rõ âm /s/ cuối từ "nice" và kéo dài âm /iː/ trong "meet".',
  },
  {
    id: 'spk-2',
    level: 'A0',
    topic: 'Giới thiệu',
    english: 'My name is Minh and I am from Vietnam.',
    ipa: '/maɪ neɪm ɪz mɪn ænd aɪ æm frʌm ˌvjetˈnæm/',
    vietnamese: 'Tên tôi là Minh và tôi đến từ Việt Nam.',
    tipVi: 'Khép môi nhẹ ở cuối từ "name" và "from".',
  },
  {
    id: 'spk-3',
    level: 'A0',
    topic: 'Cảm ơn',
    english: 'Thank you very much for your help.',
    ipa: '/θæŋk juː ˈver.i mʌtʃ fɔːr jʊr help/',
    vietnamese: 'Cảm ơn bạn rất nhiều vì đã giúp đỡ.',
    tipVi: 'Đặt đầu lưỡi giữa hai răng cho âm /θ/ trong "Thank".',
  },
  {
    id: 'spk-4',
    level: 'A0',
    topic: 'Hỏi giờ',
    english: 'Excuse me, what time is it now?',
    ipa: '/ɪkˈskjuːz miː wʌt taɪm ɪz ɪt naʊ/',
    vietnamese: 'Xin lỗi, bây giờ là mấy giờ rồi?',
    tipVi: 'Lên giọng nhẹ ở cuối câu hỏi cho tự nhiên.',
  },
  {
    id: 'spk-5',
    level: 'A0',
    topic: 'Gia đình',
    english: 'I love my family very much.',
    ipa: '/aɪ lʌv maɪ ˈfæm.ə.li ˈver.i mʌtʃ/',
    vietnamese: 'Tôi yêu gia đình của mình rất nhiều.',
    tipVi: 'Răng trên chạm môi dưới ở cuối từ "love" để bật âm /v/.',
  },
  {
    id: 'spk-6',
    level: 'A1',
    topic: 'Quán cà phê',
    english: 'Can I have an iced coffee, please?',
    ipa: '/kæn aɪ hæv æn aɪst ˈkɔː.fi pliːz/',
    vietnamese: 'Cho tôi gọi một ly cà phê đá nhé?',
    tipVi: 'Bật gió /s/ và /t/ gọn trong "iced", kéo dài /iː/ ở "please".',
  },
  {
    id: 'spk-7',
    level: 'A1',
    topic: 'Mua sắm',
    english: 'How much is this cup of tea?',
    ipa: '/haʊ mʌtʃ ɪz ðɪs kʌp ʌv tiː/',
    vietnamese: 'Tách trà này bao nhiêu tiền?',
    tipVi: 'Bật dứt khoát âm /tʃ/ cuối từ "much".',
  },
  {
    id: 'spk-8',
    level: 'A1',
    topic: 'Hỏi đường',
    english: 'Go straight and turn left at the corner.',
    ipa: '/ɡoʊ streɪt ænd tɜːrn left æt ðə ˈkɔːr.nər/',
    vietnamese: 'Đi thẳng rồi rẽ trái ở góc đường.',
    tipVi: 'Đọc đủ hai phụ âm cuối /f/ và /t/ của "left".',
  },
  {
    id: 'spk-9',
    level: 'A1',
    topic: 'Hằng ngày',
    english: 'I study English for ten minutes every day.',
    ipa: '/aɪ ˈstʌd.i ˈɪŋ.ɡlɪʃ fɔːr ten ˈmɪn.ɪts ˈev.ri deɪ/',
    vietnamese: 'Tôi học tiếng Anh mười phút mỗi ngày.',
    tipVi: 'Nhớ âm gió /s/ ở cuối "minutes" vì có 10 phút (số nhiều).',
  },
  {
    id: 'spk-10',
    level: 'A1',
    topic: 'Giao tiếp',
    english: 'Could you speak slowly, please?',
    ipa: '/kʊd juː spiːk ˈsloʊ.li pliːz/',
    vietnamese: 'Bạn có thể nói chậm lại một chút được không?',
    tipVi: 'Câu cực hữu ích khi mới học — nhấn rõ "slow" trong "slowly".',
  },
  {
    id: 'spk-11',
    level: 'A2',
    topic: 'Công việc',
    english: 'Let me check my schedule and send you an email.',
    ipa: '/let miː tʃek maɪ ˈskedʒ.uːl ænd send juː æn ˈiː.meɪl/',
    vietnamese: 'Để tôi kiểm tra lịch trình rồi gửi email cho bạn nhé.',
    tipVi: 'Ngắt nhịp nhẹ sau "schedule" để câu dài nghe mạch lạc.',
  },
  {
    id: 'spk-12',
    level: 'A2',
    topic: 'Mục tiêu',
    english: 'My goal is to speak English more confidently.',
    ipa: '/maɪ ɡoʊl ɪz tuː spiːk ˈɪŋ.ɡlɪʃ mɔːr ˈkɑːn.fɪ.dənt.li/',
    vietnamese: 'Mục tiêu của tôi là nói tiếng Anh tự tin hơn.',
    tipVi: 'Nhấn âm đầu "con" trong "confidently".',
  },
  {
    id: 'spk-13',
    level: 'A2',
    topic: 'Cuối tuần',
    english: 'We are going to watch a movie this Saturday.',
    ipa: '/wiː ɑːr ˈɡoʊ.ɪŋ tuː wɑːtʃ ə ˈmuː.vi ðɪs ˈsæt.ər.deɪ/',
    vietnamese: 'Thứ Bảy này chúng tôi dự định sẽ đi xem phim.',
    tipVi: 'Nối mượt "watch a" và bật nhẹ âm /tʃ/.',
  },
  {
    id: 'spk-14',
    level: 'A2',
    topic: 'Quá khứ',
    english: 'I visited my parents yesterday and enjoyed the trip.',
    ipa: '/aɪ ˈvɪz.ɪ.tɪd maɪ ˈper.ənts ˈjes.tər.deɪ ænd ɪnˈdʒɔɪd ðə trɪp/',
    vietnamese: 'Hôm qua tôi đã về thăm bố mẹ và rất thích chuyến đi.',
    tipVi: 'Đọc rõ đuôi /ɪd/ trong "visited" và /d/ trong "enjoyed".',
  },
];

export const MINI_STORIES: MiniStory[] = [
  {
    id: 'story-cafe',
    title: 'Buổi sáng ở quán cà phê',
    level: 'A0',
    xpReward: 15,
    lines: [
      { speaker: 'Lan', en: 'Good morning! Can I see the menu, please?', vi: 'Chào buổi sáng! Tôi có thể xem thực đơn không?' },
      { speaker: 'Nhân viên', en: 'Good morning! Here is the menu.', vi: 'Chào buổi sáng! Thực đơn của bạn đây.' },
      { speaker: 'Lan', en: 'I would like one iced coffee and bread.', vi: 'Tôi muốn một ly cà phê đá và bánh mì.' },
      { speaker: 'Nhân viên', en: 'Great. That is five dollars.', vi: 'Tuyệt vời. Tổng cộng là 5 đô la.' },
      { speaker: 'Lan', en: 'Thank you very much!', vi: 'Cảm ơn bạn rất nhiều!' },
    ],
    questions: [
      {
        promptVi: 'Lan gọi những gì ở quán cà phê?',
        options: ['Cà phê đá và bánh mì', 'Trà nóng và cơm', 'Chỉ gọi nước lọc'],
        answer: 'Cà phê đá và bánh mì',
      },
      {
        promptVi: 'Tổng hóa đơn là bao nhiêu tiền?',
        options: ['3 đô la', '5 đô la', '10 đô la'],
        answer: '5 đô la',
      },
    ],
  },
  {
    id: 'story-friend',
    title: 'Người bạn mới trong lớp học',
    level: 'A0',
    xpReward: 15,
    lines: [
      { speaker: 'Minh', en: 'Hello! My name is Minh. What is your name?', vi: 'Xin chào! Tên tôi là Minh. Tên bạn là gì?' },
      { speaker: 'Anna', en: 'Hi Minh! I am Anna. Nice to meet you.', vi: 'Chào Minh! Tôi là Anna. Rất vui được gặp bạn.' },
      { speaker: 'Minh', en: 'Where are you from, Anna?', vi: 'Bạn đến từ đâu vậy Anna?' },
      { speaker: 'Anna', en: 'I am from Canada. I live in Hanoi now.', vi: 'Tôi đến từ Canada. Hiện tại tôi sống ở Hà Nội.' },
      { speaker: 'Minh', en: 'Welcome to Vietnam!', vi: 'Chào mừng bạn đến Việt Nam!' },
    ],
    questions: [
      {
        promptVi: 'Anna đến từ quốc gia nào?',
        options: ['Canada', 'Anh', 'Việt Nam'],
        answer: 'Canada',
      },
      {
        promptVi: 'Hiện tại Anna đang sống ở đâu?',
        options: ['Hà Nội', 'Đà Nẵng', 'London'],
        answer: 'Hà Nội',
      },
    ],
  },
  {
    id: 'story-station',
    title: 'Hỏi đường ra nhà ga',
    level: 'A1',
    xpReward: 15,
    lines: [
      { speaker: 'Nam', en: 'Excuse me, where is the train station?', vi: 'Xin lỗi, nhà ga tàu hỏa ở đâu vậy ạ?' },
      { speaker: 'Người dân', en: 'It is very near here.', vi: 'Nó ở rất gần đây thôi.' },
      { speaker: 'Người dân', en: 'Go straight for two minutes, then turn right.', vi: 'Đi thẳng khoảng hai phút rồi rẽ phải.' },
      { speaker: 'Nam', en: 'Is it next to the hotel?', vi: 'Có phải nó ở cạnh khách sạn không ạ?' },
      { speaker: 'Người dân', en: 'Yes! You can see it easily.', vi: 'Đúng rồi! Bạn sẽ nhìn thấy ngay.' },
    ],
    questions: [
      {
        promptVi: 'Sau khi đi thẳng 2 phút, Nam cần rẽ hướng nào?',
        options: ['Rẽ phải (turn right)', 'Rẽ trái (turn left)', 'Quay lại'],
        answer: 'Rẽ phải (turn right)',
      },
      {
        promptVi: 'Nhà ga tàu hỏa nằm cạnh địa điểm nào?',
        options: ['Khách sạn (hotel)', 'Sân bay (airport)', 'Công viên (park)'],
        answer: 'Khách sạn (hotel)',
      },
    ],
  },
  {
    id: 'story-morning',
    title: 'Một buổi sáng hiệu quả',
    level: 'A1',
    xpReward: 15,
    lines: [
      { speaker: 'Hương', en: 'I wake up at six thirty every morning.', vi: 'Tôi thức dậy lúc 6 giờ 30 mỗi sáng.' },
      { speaker: 'Hương', en: 'First, I drink a glass of water.', vi: 'Đầu tiên, tôi uống một ly nước lọc.' },
      { speaker: 'Hương', en: 'Then I study English for ten minutes.', vi: 'Sau đó tôi học tiếng Anh trong mười phút.' },
      { speaker: 'Hương', en: 'At eight o’clock, I take the bus to work.', vi: 'Lúc 8 giờ, tôi đi xe buýt tới chỗ làm.' },
    ],
    questions: [
      {
        promptVi: 'Hương làm gì đầu tiên sau khi thức dậy?',
        options: ['Uống một ly nước lọc', 'Đi xe buýt ngay', 'Ăn bánh mì'],
        answer: 'Uống một ly nước lọc',
      },
      {
        promptVi: 'Hương đi làm bằng phương tiện gì?',
        options: ['Xe buýt (bus)', 'Tàu hỏa (train)', 'Đi bộ'],
        answer: 'Xe buýt (bus)',
      },
    ],
  },
  {
    id: 'story-meeting',
    title: 'Chuẩn bị cuộc họp đầu tuần',
    level: 'A2',
    xpReward: 20,
    lines: [
      { speaker: 'Tuấn', en: 'Hi Linh, do we have a team meeting this morning?', vi: 'Chào Linh, sáng nay chúng ta có họp nhóm không?' },
      { speaker: 'Linh', en: 'Yes, it starts at nine thirty in room two.', vi: 'Có, cuộc họp bắt đầu lúc 9 giờ 30 ở phòng số 2.' },
      { speaker: 'Tuấn', en: 'Great. I will send you the project schedule now.', vi: 'Tuyệt. Bây giờ mình sẽ gửi lịch trình dự án cho bạn.' },
      { speaker: 'Linh', en: 'Thanks! Remember the deadline is next Friday.', vi: 'Cảm ơn nhé! Nhớ là hạn chót vào thứ Sáu tuần tới.' },
    ],
    questions: [
      {
        promptVi: 'Cuộc họp nhóm bắt đầu lúc mấy giờ?',
        options: ['9 giờ 30', '8 giờ', '10 giờ 30'],
        answer: '9 giờ 30',
      },
      {
        promptVi: 'Hạn chót của dự án là khi nào?',
        options: ['Thứ Sáu tuần tới', 'Hôm nay', 'Thứ Hai tuần tới'],
        answer: 'Thứ Sáu tuần tới',
      },
    ],
  },
  {
    id: 'story-weekend',
    title: 'Chuyến đi biển cuối tuần',
    level: 'A2',
    xpReward: 20,
    lines: [
      { speaker: 'Vy', en: 'How was your weekend trip, Khoa?', vi: 'Chuyến đi cuối tuần của bạn thế nào Khoa?' },
      { speaker: 'Khoa', en: 'It was amazing! We visited Da Nang beach.', vi: 'Tuyệt vời lắm! Chúng mình đã ghé thăm biển Đà Nẵng.' },
      { speaker: 'Vy', en: 'Was the weather sunny?', vi: 'Thời tiết có nắng đẹp không?' },
      { speaker: 'Khoa', en: 'Yes, it was warm and clear. I really enjoyed it.', vi: 'Có, trời ấm và quang đãng. Mình thực sự rất thích.' },
    ],
    questions: [
      {
        promptVi: 'Khoa đã đi đâu vào cuối tuần?',
        options: ['Biển Đà Nẵng', 'Hà Nội', 'Rạp chiếu phim'],
        answer: 'Biển Đà Nẵng',
      },
      {
        promptVi: 'Thời tiết trong chuyến đi như thế nào?',
        options: ['Ấm áp và quang đãng', 'Mưa to cả ngày', 'Rất lạnh'],
        answer: 'Ấm áp và quang đãng',
      },
    ],
  },
];

export const GRAMMAR_TOPICS: GrammarTopic[] = [
  {
    id: 'gram-tobe',
    number: '01',
    title: 'Động từ To Be (am / is / are)',
    shortDesc: 'Dùng để giới thiệu tên, nghề nghiệp, cảm xúc và trạng thái.',
    level: 'A0',
    formula: 'I + am  |  He / She / It + is  |  You / We / They + are',
    tipVi: 'Nhớ mẹo nhanh: Chỉ mình "I" đi với "am", số ít (1 người/vật) đi với "is", số nhiều và "You" đi với "are".',
    xpReward: 15,
    examples: [
      { en: 'I am a beginner.', vi: 'Tôi là người mới học.', highlight: 'am' },
      { en: 'She is my sister.', vi: 'Cô ấy là em gái tôi.', highlight: 'is' },
      { en: 'We are happy today.', vi: 'Hôm nay chúng tôi rất vui.', highlight: 'are' },
    ],
    questions: [
      {
        sentence: 'I _____ from Vietnam.',
        options: ['am', 'is', 'are'],
        answer: 'am',
        explainVi: 'Chủ ngữ "I" luôn đi cùng động từ "am".',
      },
      {
        sentence: 'My mother _____ very kind.',
        options: ['is', 'am', 'are'],
        answer: 'is',
        explainVi: '"My mother" là ngôi thứ 3 số ít (1 người) nên dùng "is".',
      },
      {
        sentence: 'They _____ my best friends.',
        options: ['are', 'is', 'am'],
        answer: 'are',
        explainVi: '"They" là số nhiều nên dùng "are".',
      },
    ],
  },
  {
    id: 'gram-aan',
    number: '02',
    title: 'Dùng "a" hay "an" (Một...)',
    shortDesc: 'Đứng trước danh từ đếm được số ít.',
    level: 'A0',
    formula: 'an + âm nguyên âm (u, e, o, a, i)   |   a + các âm còn lại',
    tipVi: 'Nhớ nhanh bằng mẹo "Uể Oải" (u, e, o, a, i): từ bắt đầu bằng âm nguyên âm dùng "an" cho dễ nối miệng.',
    xpReward: 15,
    examples: [
      { en: 'I eat an apple.', vi: 'Tôi ăn một quả táo.', highlight: 'an apple' },
      { en: 'She has a book.', vi: 'Cô ấy có một quyển sách.', highlight: 'a book' },
      { en: 'This is an easy lesson.', vi: 'Đây là một bài học dễ.', highlight: 'an easy' },
    ],
    questions: [
      {
        sentence: 'I would like _____ iced coffee.',
        options: ['an', 'a'],
        answer: 'an',
        explainVi: '"iced" bắt đầu bằng nguyên âm /aɪ/ nên dùng "an".',
      },
      {
        sentence: 'He works in _____ office.',
        options: ['an', 'a'],
        answer: 'an',
        explainVi: '"office" bắt đầu bằng âm nguyên âm "o" nên dùng "an".',
      },
      {
        sentence: 'I have _____ brother.',
        options: ['a', 'an'],
        answer: 'a',
        explainVi: '"brother" bắt đầu bằng phụ âm /b/ nên dùng "a".',
      },
    ],
  },
  {
    id: 'gram-plural',
    number: '03',
    title: 'Danh từ số nhiều (+s)',
    shortDesc: 'Khi nói từ 2 đồ vật hoặc 2 người trở lên.',
    level: 'A0',
    formula: '1 cái: book   →   Từ 2 cái trở lên: books (+s / +es)',
    tipVi: 'Tiếng Việt không đổi từ ("hai quyển sách"), nhưng tiếng Anh BẮT BUỘC thêm -s vào cuối từ ("two books").',
    xpReward: 15,
    examples: [
      { en: 'I have two books.', vi: 'Tôi có hai quyển sách.', highlight: 'books' },
      { en: 'There are three apples.', vi: 'Có ba quả táo.', highlight: 'apples' },
      { en: 'Two buses are coming.', vi: 'Hai chiếc xe buýt đang tới.', highlight: 'buses' },
    ],
    questions: [
      {
        sentence: 'I study for ten _____ every day.',
        options: ['minutes', 'minute'],
        answer: 'minutes',
        explainVi: '10 phút là số nhiều nên "minute" phải thêm "s" thành "minutes".',
      },
      {
        sentence: 'She has three _____.',
        options: ['friends', 'friend'],
        answer: 'friends',
        explainVi: '"Three" (ba) là số nhiều nên dùng "friends".',
      },
      {
        sentence: 'I have one _____.',
        options: ['ticket', 'tickets'],
        answer: 'ticket',
        explainVi: '"One" là số ít (1 tấm vé) nên giữ nguyên "ticket".',
      },
    ],
  },
  {
    id: 'gram-possessive',
    number: '04',
    title: 'Từ sở hữu (My / Your / His / Her)',
    shortDesc: 'Nói đồ vật hoặc người thân thuộc về ai.',
    level: 'A0',
    formula: 'My (của tôi) · Your (của bạn) · His (của anh ấy) · Her (của cô ấy)',
    tipVi: 'Luôn đặt trực tiếp trước danh từ, không cần chữ "của": My name = Tên của tôi.',
    xpReward: 15,
    examples: [
      { en: 'My phone is on the table.', vi: 'Điện thoại của tôi ở trên bàn.', highlight: 'My' },
      { en: 'What is your name?', vi: 'Tên của bạn là gì?', highlight: 'your' },
      { en: 'Her sister is a student.', vi: 'Em gái của cô ấy là sinh viên.', highlight: 'Her' },
    ],
    questions: [
      {
        sentence: 'Hello! _____ name is Lan.',
        options: ['My', 'I', 'Me'],
        answer: 'My',
        explainVi: 'Trước danh từ "name" dùng tính từ sở hữu "My" (Tên của tôi).',
      },
      {
        sentence: 'This is Minh. _____ brother is tall.',
        options: ['His', 'Her', 'He'],
        answer: 'His',
        explainVi: 'Minh là nam nên "anh trai của anh ấy" dùng "His".',
      },
      {
        sentence: 'Welcome to _____ home!',
        options: ['my', 'I', 'am'],
        answer: 'my',
        explainVi: '"My home" có nghĩa là ngôi nhà của tôi.',
      },
    ],
  },
  {
    id: 'gram-present',
    number: '05',
    title: 'Thì hiện tại đơn (Thói quen mỗi ngày)',
    shortDesc: 'Kể về việc bạn làm lặp đi lặp lại hằng ngày.',
    level: 'A1',
    formula: 'I / You / We / They + Động từ gốc   |   He / She / It + Động từ + s',
    tipVi: 'Chỉ cần nhớ 1 điểm: đi với He / She / It (1 người khác) thì thêm "s" vào đuôi động từ.',
    xpReward: 15,
    examples: [
      { en: 'I drink coffee every morning.', vi: 'Tôi uống cà phê mỗi sáng.', highlight: 'drink' },
      { en: 'He drinks tea every morning.', vi: 'Anh ấy uống trà mỗi sáng.', highlight: 'drinks' },
      { en: 'She reads books before bed.', vi: 'Cô ấy đọc sách trước khi ngủ.', highlight: 'reads' },
    ],
    questions: [
      {
        sentence: 'I _____ English every evening.',
        options: ['study', 'studies'],
        answer: 'study',
        explainVi: 'Chủ ngữ "I" giữ nguyên động từ gốc "study".',
      },
      {
        sentence: 'My father _____ tea every morning.',
        options: ['drinks', 'drink'],
        answer: 'drinks',
        explainVi: '"My father" tương đương "He" nên động từ thêm "s" thành "drinks".',
      },
      {
        sentence: 'We _____ up at six thirty.',
        options: ['wake', 'wakes'],
        answer: 'wake',
        explainVi: 'Chủ ngữ số nhiều "We" giữ nguyên động từ gốc "wake".',
      },
    ],
  },
  {
    id: 'gram-wh',
    number: '06',
    title: 'Câu hỏi cơ bản (What / Where / How)',
    shortDesc: 'Ba từ để hỏi giúp bạn giao tiếp được ngay lập tức.',
    level: 'A1',
    formula: 'What (Cái gì) · Where (Ở đâu) · How (Như thế nào / Bao nhiêu)',
    tipVi: 'Đặt từ để hỏi ngay đầu câu, sau đó đảo "is / are" lên trước chủ ngữ: Where is the hotel?',
    xpReward: 15,
    examples: [
      { en: 'What time is it?', vi: 'Bây giờ là mấy giờ?', highlight: 'What' },
      { en: 'Where is the airport?', vi: 'Sân bay ở đâu?', highlight: 'Where' },
      { en: 'How much is this bread?', vi: 'Bánh mì này bao nhiêu tiền?', highlight: 'How much' },
    ],
    questions: [
      {
        sentence: '_____ is the train station?',
        options: ['Where', 'What', 'How'],
        answer: 'Where',
        explainVi: 'Hỏi vị trí địa điểm luôn dùng "Where" (Ở đâu).',
      },
      {
        sentence: '_____ are you today?',
        options: ['How', 'Where', 'What'],
        answer: 'How',
        explainVi: '"How are you?" dùng để hỏi thăm sức khỏe (Bạn thế nào?).',
      },
      {
        sentence: '_____ is your phone number?',
        options: ['What', 'Where', 'How'],
        answer: 'What',
        explainVi: 'Hỏi thông tin (tên, số điện thoại, giờ) dùng "What".',
      },
    ],
  },
  {
    id: 'gram-can',
    number: '07',
    title: 'Nói khả năng & nhờ giúp với "Can"',
    shortDesc: 'Diễn đạt việc bạn có thể làm hoặc hỏi xin lịch sự.',
    level: 'A1',
    formula: 'Chủ ngữ + can / can’t + Động từ nguyên mẫu (không thêm s)',
    tipVi: '"Can" cực dễ dùng vì mọi chủ ngữ (I, You, He, She...) đều dùng giống hệt nhau, không bao giờ phải chia!',
    xpReward: 15,
    examples: [
      { en: 'I can speak a little English.', vi: 'Tôi có thể nói một chút tiếng Anh.', highlight: 'can speak' },
      { en: 'Can you help me?', vi: 'Bạn có thể giúp tôi không?', highlight: 'Can you' },
      { en: 'She can’t swim.', vi: 'Cô ấy không biết bơi.', highlight: 'can’t' },
    ],
    questions: [
      {
        sentence: 'I _____ understand now.',
        options: ['can', 'cans'],
        answer: 'can',
        explainVi: '"Can" không bao giờ thêm "s".',
      },
      {
        sentence: '_____ I have some water, please?',
        options: ['Can', 'Am', 'Are'],
        answer: 'Can',
        explainVi: '"Can I have...?" là mẫu câu gọi đồ uống / xin giúp đỡ rất tự nhiên.',
      },
      {
        sentence: 'He can _____ very well.',
        options: ['cook', 'cooks'],
        answer: 'cook',
        explainVi: 'Sau "can" luôn là động từ nguyên mẫu không thêm "s".',
      },
    ],
  },
  {
    id: 'gram-prepositions',
    number: '08',
    title: 'Giới từ thời gian (At / On / In)',
    shortDesc: 'Chọn đúng giới từ trước giờ, thứ và buổi trong ngày.',
    level: 'A1',
    formula: 'at + giờ (at 7:00)  |  on + thứ/ngày (on Monday)  |  in + buổi/tháng (in the morning)',
    tipVi: 'Nhớ từ nhỏ đến lớn: Giờ cụ thể (at) → Ngày/Thứ (on) → Buổi/Tháng/Năm rộng hơn (in).',
    xpReward: 15,
    examples: [
      { en: 'I wake up at 6:30.', vi: 'Tôi thức dậy lúc 6 giờ 30.', highlight: 'at 6:30' },
      { en: 'We meet on Monday.', vi: 'Chúng tôi gặp nhau vào thứ Hai.', highlight: 'on Monday' },
      { en: 'I drink coffee in the morning.', vi: 'Tôi uống cà phê vào buổi sáng.', highlight: 'in the morning' },
    ],
    questions: [
      {
        sentence: 'Breakfast is ready _____ seven o’clock.',
        options: ['at', 'on', 'in'],
        answer: 'at',
        explainVi: 'Trước giờ cụ thể luôn dùng "at".',
      },
      {
        sentence: 'I study English _____ the evening.',
        options: ['in', 'at', 'on'],
        answer: 'in',
        explainVi: 'Các buổi trong ngày (morning, afternoon, evening) dùng "in".',
      },
      {
        sentence: 'See you _____ Sunday!',
        options: ['on', 'at', 'in'],
        answer: 'on',
        explainVi: 'Trước các thứ trong tuần luôn dùng "on".',
      },
    ],
  },
  {
    id: 'gram-past',
    number: '09',
    title: 'Quá khứ đơn cơ bản (+ed)',
    shortDesc: 'Kể lại việc đã xảy ra hôm qua hoặc tuần trước.',
    level: 'A2',
    formula: 'Chủ ngữ + Động từ thêm -ed  (ví dụ: visited, watched, enjoyed)',
    tipVi: 'Gặp các từ như "yesterday" (hôm qua) hoặc "last week" (tuần trước) → chia động từ sang quá khứ!',
    xpReward: 20,
    examples: [
      { en: 'I visited my parents yesterday.', vi: 'Hôm qua tôi đã về thăm bố mẹ.', highlight: 'visited' },
      { en: 'We watched a great movie.', vi: 'Chúng tôi đã xem một bộ phim rất hay.', highlight: 'watched' },
      { en: 'She enjoyed the weekend trip.', vi: 'Cô ấy rất thích chuyến đi cuối tuần.', highlight: 'enjoyed' },
    ],
    questions: [
      {
        sentence: 'I _____ my friend yesterday.',
        options: ['visited', 'visit'],
        answer: 'visited',
        explainVi: 'Có "yesterday" (hôm qua) nên động từ chia quá khứ thành "visited".',
      },
      {
        sentence: 'We _____ the beach trip last week.',
        options: ['enjoyed', 'enjoy'],
        answer: 'enjoyed',
        explainVi: '"Last week" (tuần trước) là quá khứ nên dùng "enjoyed".',
      },
      {
        sentence: 'He _____ English for 20 minutes last night.',
        options: ['studied', 'study'],
        answer: 'studied',
        explainVi: '"Study" chuyển sang quá khứ đổi y → ied thành "studied".',
      },
    ],
  },
  {
    id: 'gram-going-to',
    number: '10',
    title: 'Nói dự định với "going to"',
    shortDesc: 'Chia sẻ kế hoạch bạn sắp làm trong tương lai gần.',
    level: 'A2',
    formula: 'Chủ ngữ + am / is / are + going to + Động từ gốc',
    tipVi: 'Dùng khi bạn đã lên kế hoạch trước: "I am going to relax" = Tôi định sẽ thư giãn.',
    xpReward: 20,
    examples: [
      { en: 'I am going to study tonight.', vi: 'Tối nay tôi định sẽ học bài.', highlight: 'am going to' },
      { en: 'We are going to watch a movie.', vi: 'Chúng tôi dự định sẽ đi xem phim.', highlight: 'are going to' },
      { en: 'She is going to visit Hanoi.', vi: 'Cô ấy dự định sẽ ghé thăm Hà Nội.', highlight: 'is going to' },
    ],
    questions: [
      {
        sentence: 'I _____ going to relax at home.',
        options: ['am', 'is', 'are'],
        answer: 'am',
        explainVi: 'Chủ ngữ "I" đi với "am going to".',
      },
      {
        sentence: 'We are going to _____ a movie on Saturday.',
        options: ['watch', 'watched'],
        answer: 'watch',
        explainVi: 'Sau "going to" luôn là động từ nguyên mẫu "watch".',
      },
      {
        sentence: 'She _____ going to send an email.',
        options: ['is', 'are', 'am'],
        answer: 'is',
        explainVi: 'Chủ ngữ "She" dùng "is going to".',
      },
    ],
  },
];
