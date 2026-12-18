import type { UiLang } from './i18n';

export type Topic = 'start' | 'privacy' | 'scans' | 'problems';

interface Entry {
  q: string;
  /** Respuesta corta (tarjeta) */
  a: string;
  /** Respuesta completa (ventana): párrafos */
  more?: string[];
  /** Pasos numerados */
  steps?: string[];
}

export interface Faq {
  id: string;
  topic: Topic;
  /** Preguntas relacionadas */
  related?: string[];
  common?: boolean;
  text: Record<UiLang, Entry>;
}

export const FAQ: Faq[] = [
  {
    id: 'que-hace',
    topic: 'start',
    common: true,
    related: ['que-es-epub', 'es-gratis'],
    text: {
      es: {
        q: '¿Qué hace esta web?',
        a: 'Convierte un PDF en un libro EPUB, que se lee cómodo en el móvil o en un lector porque el texto se adapta a la pantalla.',
        more: ['Un PDF es como una foto de cada página: en un móvil tienes que hacer zoom y moverte de un lado a otro. Un EPUB es texto que se recoloca solo, y puedes cambiar la letra, el tamaño y el color de fondo.', 'Sirve con PDF que tienen texto y con PDF escaneados (fotos de páginas), en español, inglés o árabe.'],
      },
      en: {
        q: 'What does this website do?',
        a: 'It turns a PDF into an EPUB book, which is easy to read on a phone or e-reader because the text fits the screen.',
        more: ['A PDF is like a photo of each page: on a phone you have to zoom in and scroll sideways. An EPUB is text that rearranges itself, and you can change the font, the size and the background colour.', 'It works with PDFs that contain text and with scanned PDFs (photos of pages), in Spanish, English or Arabic.'],
      },
      ar: {
        q: 'ماذا يفعل هذا الموقع؟',
        a: 'يحوّل ملف PDF إلى كتاب EPUB تسهل قراءته على الهاتف أو القارئ الإلكتروني لأن النص يتكيّف مع الشاشة.',
        more: ['ملف PDF يشبه صورة لكل صفحة: على الهاتف تحتاج إلى التكبير والتحريك يمينًا ويسارًا. أما EPUB فهو نص يعيد ترتيب نفسه، ويمكنك تغيير الخط والحجم ولون الخلفية.', 'يعمل مع ملفات PDF التي تحتوي على نص ومع الملفات الممسوحة ضوئيًا (صور للصفحات)، بالإسبانية أو الإنجليزية أو العربية.'],
      },
    },
  },
  {
    id: 'es-gratis',
    topic: 'start',
    common: true,
    related: ['se-sube', 'instalar'],
    text: {
      es: { q: '¿Es gratis? ¿Tengo que registrarme?', a: 'Es gratis y no hace falta cuenta, ni correo, ni contraseña. Abres la web y conviertes.' },
      en: { q: 'Is it free? Do I need to sign up?', a: 'It is free and you need no account, email or password. Open the website and convert.' },
      ar: { q: 'هل هو مجاني؟ هل أحتاج إلى التسجيل؟', a: 'مجاني ولا تحتاج إلى حساب أو بريد إلكتروني أو كلمة مرور. افتح الموقع وابدأ التحويل.' },
    },
  },
  {
    id: 'que-es-epub',
    topic: 'start',
    related: ['que-hace', 'instalar'],
    text: {
      es: {
        q: '¿Qué es un EPUB y con qué lo abro?',
        a: 'Es el formato estándar de los libros electrónicos. Lo abren casi todas las apps de lectura.',
        steps: ['En Android: Google Play Libros, Moon+ Reader o ReadEra.', 'En iPhone, iPad o Mac: la app Libros de Apple.', 'En Kobo y PocketBook: cópialo al lector con el cable.', 'En Kindle: usa «Enviar a Kindle» de Amazon, que acepta EPUB.'],
      },
      en: {
        q: 'What is an EPUB and what do I open it with?',
        a: 'It is the standard format for e-books. Almost every reading app opens it.',
        steps: ['On Android: Google Play Books, Moon+ Reader or ReadEra.', 'On iPhone, iPad or Mac: Apple’s Books app.', 'On Kobo and PocketBook: copy it to the reader with the cable.', 'On Kindle: use Amazon’s “Send to Kindle”, which accepts EPUB.'],
      },
      ar: {
        q: 'ما هو EPUB وبماذا أفتحه؟',
        a: 'هو الصيغة القياسية للكتب الإلكترونية، وتفتحه تقريبًا كل تطبيقات القراءة.',
        steps: ['على أندرويد: Google Play Books أو Moon+ Reader أو ReadEra.', 'على آيفون أو آيباد أو ماك: تطبيق «الكتب» من Apple.', 'على Kobo وPocketBook: انسخه إلى القارئ بالكابل.', 'على Kindle: استخدم خدمة «Send to Kindle» من أمازون، فهي تقبل EPUB.'],
      },
    },
  },
  {
    id: 'instalar',
    topic: 'start',
    related: ['sin-internet'],
    text: {
      es: {
        q: '¿Puedo instalarla en el móvil?',
        a: 'Sí. Se instala como una app y luego funciona aunque no tengas internet.',
        steps: ['Abre la web en Chrome (Android) o Safari (iPhone).', 'Abre el menú del navegador.', 'Toca «Añadir a pantalla de inicio» o «Instalar app».'],
      },
      en: {
        q: 'Can I install it on my phone?',
        a: 'Yes. It installs like an app and then works even without internet.',
        steps: ['Open the website in Chrome (Android) or Safari (iPhone).', 'Open the browser menu.', 'Tap “Add to Home screen” or “Install app”.'],
      },
      ar: {
        q: 'هل يمكنني تثبيته على هاتفي؟',
        a: 'نعم. يُثبَّت كتطبيق، ثم يعمل حتى من دون إنترنت.',
        steps: ['افتح الموقع في Chrome (أندرويد) أو Safari (آيفون).', 'افتح قائمة المتصفح.', 'اضغط «إضافة إلى الشاشة الرئيسية» أو «تثبيت التطبيق».'],
      },
    },
  },
  {
    id: 'se-sube',
    topic: 'privacy',
    common: true,
    related: ['que-guarda', 'sin-internet'],
    text: {
      es: {
        q: '¿Se sube mi PDF a algún sitio?',
        a: 'No. Todo se hace dentro de tu navegador, en tu dispositivo. Nadie más ve tu archivo.',
        more: ['Lo único que se descarga de internet, la primera vez, son las herramientas para leer páginas escaneadas de cada idioma. Son las mismas para todo el mundo y no llevan nada tuyo.'],
      },
      en: {
        q: 'Is my PDF uploaded anywhere?',
        a: 'No. Everything happens inside your browser, on your device. Nobody else sees your file.',
        more: ['The only thing downloaded from the internet, the first time, is the tool that reads scanned pages in each language. It is the same for everyone and carries nothing of yours.'],
      },
      ar: {
        q: 'هل يُرفع ملفي إلى أي مكان؟',
        a: 'لا. كل شيء يحدث داخل متصفحك، على جهازك. لا يرى ملفك أحد غيرك.',
        more: ['الشيء الوحيد الذي يُنزَّل من الإنترنت في المرة الأولى هو أداة قراءة الصفحات الممسوحة لكل لغة. وهي واحدة للجميع ولا تحمل شيئًا يخصك.'],
      },
    },
  },
  {
    id: 'que-guarda',
    topic: 'privacy',
    related: ['se-paro', 'se-sube'],
    text: {
      es: {
        q: '¿Qué se guarda en mi dispositivo y cómo lo borro?',
        a: 'Se guarda el avance de cada libro para poder seguir si cierras la página. Solo en tu navegador.',
        steps: ['Para borrar un libro: ábrelo otra vez y pulsa «Empezar de cero».', 'Para borrarlo todo: en los ajustes del navegador, borra los datos de este sitio.'],
      },
      en: {
        q: 'What is stored on my device and how do I delete it?',
        a: 'The progress of each book is stored so you can carry on if you close the page. Only in your browser.',
        steps: ['To delete one book: open it again and press “Start again”.', 'To delete everything: in your browser settings, clear this site’s data.'],
      },
      ar: {
        q: 'ماذا يُحفظ على جهازي وكيف أحذفه؟',
        a: 'يُحفظ تقدّم كل كتاب حتى تتمكن من المتابعة إذا أغلقت الصفحة. في متصفحك فقط.',
        steps: ['لحذف كتاب: افتحه مرة أخرى واضغط «ابدأ من جديد».', 'لحذف كل شيء: من إعدادات المتصفح، امسح بيانات هذا الموقع.'],
      },
    },
  },
  {
    id: 'tarda',
    topic: 'scans',
    common: true,
    related: ['memoria', 'errores'],
    text: {
      es: {
        q: '¿Por qué tarda tanto con los PDF escaneados?',
        a: 'Porque tu dispositivo tiene que leer cada página como una foto, letra a letra. Un PDF con texto va mucho más rápido.',
        more: ['Cada página escaneada puede tardar de 5 a 30 segundos según tu equipo. Un libro de 300 páginas puede llevar una hora o más en un móvil.', 'Puedes dejarlo trabajando y pausarlo cuando quieras: lo hecho se guarda.'],
      },
      en: {
        q: 'Why does it take so long with scanned PDFs?',
        a: 'Because your device has to read each page like a photo, letter by letter. A PDF with text is much faster.',
        more: ['Each scanned page can take 5 to 30 seconds depending on your device. A 300-page book can take an hour or more on a phone.', 'You can leave it working and pause it whenever you like: progress is saved.'],
      },
      ar: {
        q: 'لماذا يستغرق وقتًا طويلًا مع الملفات الممسوحة؟',
        a: 'لأن جهازك يقرأ كل صفحة كصورة، حرفًا حرفًا. أما ملف PDF الذي فيه نص فأسرع بكثير.',
        more: ['قد تستغرق كل صفحة ممسوحة من 5 إلى 30 ثانية حسب جهازك. وقد يستغرق كتاب من 300 صفحة ساعة أو أكثر على الهاتف.', 'يمكنك تركه يعمل وإيقافه متى شئت: يُحفظ ما أُنجز.'],
      },
    },
  },
  {
    id: 'errores',
    topic: 'scans',
    common: true,
    related: ['arabe', 'tarda'],
    text: {
      es: {
        q: 'El texto sale con errores. ¿Qué hago?',
        a: 'Revisa las páginas marcadas como dudosas antes de descargar. Puedes volver a leerlas o corregirlas a mano.',
        steps: ['Comprueba que solo están marcados los idiomas que salen en el libro.', 'En la lista de páginas, pulsa «Revisar» en una dudosa.', 'Prueba «Volver a leer» con otra limpieza de imagen o con «Una sola columna».', 'Si sigue mal, corrige el texto y pulsa «Guardar texto».'],
      },
      en: {
        q: 'The text has mistakes. What do I do?',
        a: 'Check the pages marked as doubtful before downloading. You can read them again or fix them by hand.',
        steps: ['Make sure only the languages used in the book are ticked.', 'In the list of pages, press “Check” on a doubtful one.', 'Try “Read again” with another image clean-up or with “A single column”.', 'If it is still wrong, fix the text and press “Save text”.'],
      },
      ar: {
        q: 'يظهر النص بأخطاء. ماذا أفعل؟',
        a: 'راجع الصفحات المشكوك فيها قبل التنزيل. يمكنك إعادة قراءتها أو تصحيحها يدويًا.',
        steps: ['تأكد من اختيار اللغات الموجودة في الكتاب فقط.', 'في قائمة الصفحات، اضغط «مراجعة» على صفحة مشكوك فيها.', 'جرّب «أعد القراءة» مع تنظيف آخر للصورة أو مع «عمود واحد».', 'إذا بقي الخطأ، صحّح النص واضغط «احفظ النص».'],
      },
    },
  },
  {
    id: 'arabe',
    topic: 'scans',
    related: ['errores', 'gris'],
    text: {
      es: {
        q: '¿Funciona bien con libros en árabe?',
        a: 'Sí. El EPUB va de derecha a izquierda y conserva el tashkil. En páginas escaneadas puede fallar alguna letra.',
        more: ['Si el libro mezcla árabe con citas en inglés o español, marca los dos idiomas.', 'Algunos PDF árabes guardan el texto al revés o con letras raras. La app lo detecta y lee esas páginas como imagen.'],
      },
      en: {
        q: 'Does it work well with books in Arabic?',
        a: 'Yes. The EPUB runs right to left and keeps the diacritics (tashkil). On scanned pages a letter may be wrong here and there.',
        more: ['If the book mixes Arabic with quotes in English or Spanish, tick both languages.', 'Some Arabic PDFs store their text backwards or with odd letters. The app spots this and reads those pages as images.'],
      },
      ar: {
        q: 'هل يعمل جيدًا مع الكتب العربية؟',
        a: 'نعم. يكون كتاب EPUB من اليمين إلى اليسار ويحافظ على التشكيل. وفي الصفحات الممسوحة قد يخطئ في بعض الحروف.',
        more: ['إذا كان الكتاب يمزج العربية باقتباسات بالإنجليزية أو الإسبانية، فاختر اللغتين.', 'بعض ملفات PDF العربية تحفظ النص معكوسًا أو بحروف غريبة. يكتشف التطبيق ذلك ويقرأ تلك الصفحات كصور.'],
      },
    },
  },
  {
    id: 'gris',
    topic: 'scans',
    related: ['arabe'],
    text: {
      es: {
        q: '¿Por qué salen números de página y cabeceras en gris?',
        a: 'Para no perder nada del original. Se ven pequeños y en gris para que no molesten al leer.',
        more: ['Las tablas y las fórmulas entran como imagen, porque convertidas en texto se desordenan. Las fotos de los PDF con texto también se conservan.'],
      },
      en: {
        q: 'Why are there page numbers and headers in grey?',
        a: 'So nothing from the original is lost. They are small and grey so they do not get in the way.',
        more: ['Tables and formulas go in as images, because they get jumbled when turned into text. Pictures in text PDFs are kept too.'],
      },
      ar: {
        q: 'لماذا تظهر أرقام الصفحات والرؤوس باللون الرمادي؟',
        a: 'حتى لا يضيع شيء من الأصل. تظهر صغيرة ورمادية كي لا تزعجك أثناء القراءة.',
        more: ['تدخل الجداول والمعادلات كصور، لأنها تختلط إذا حُوّلت إلى نص. وتُحفظ أيضًا صور ملفات PDF النصية.'],
      },
    },
  },
  {
    id: 'se-paro',
    topic: 'problems',
    common: true,
    related: ['memoria', 'que-guarda'],
    text: {
      es: {
        q: 'Cerré la página a mitad. ¿Lo pierdo todo?',
        a: 'No. Abre la web y elige el mismo PDF: verás cuántas páginas llevas y seguirá desde ahí.',
      },
      en: {
        q: 'I closed the page halfway. Do I lose everything?',
        a: 'No. Open the website and choose the same PDF: you will see how many pages are done and it will carry on from there.',
      },
      ar: {
        q: 'أغلقت الصفحة في المنتصف. هل أفقد كل شيء؟',
        a: 'لا. افتح الموقع واختر ملف PDF نفسه: سترى عدد الصفحات المنجزة وسيتابع من هناك.',
      },
    },
  },
  {
    id: 'no-abre',
    topic: 'problems',
    related: ['que-hace'],
    text: {
      es: {
        q: 'Dice que no puede abrir el PDF',
        a: 'Suele pasar con PDF protegidos con contraseña o dañados.',
        steps: ['Comprueba que el PDF se abre en otro programa.', 'Si tiene contraseña, ábrelo y guárdalo sin ella («Imprimir» como PDF sirve).', 'Prueba a descargarlo otra vez por si llegó a medias.'],
      },
      en: {
        q: 'It says it cannot open the PDF',
        a: 'This usually happens with password-protected or damaged PDFs.',
        steps: ['Check that the PDF opens in another program.', 'If it has a password, open it and save it without one (“Print” to PDF works).', 'Try downloading it again in case it arrived incomplete.'],
      },
      ar: {
        q: 'يقول إنه لا يستطيع فتح ملف PDF',
        a: 'يحدث هذا عادةً مع الملفات المحمية بكلمة مرور أو التالفة.',
        steps: ['تأكد من أن الملف يُفتح في برنامج آخر.', 'إذا كان محميًا بكلمة مرور، افتحه واحفظه من دونها («طباعة» إلى PDF تفي بالغرض).', 'جرّب تنزيله مرة أخرى في حال وصل ناقصًا.'],
      },
    },
  },
  {
    id: 'memoria',
    topic: 'problems',
    related: ['tarda', 'se-paro'],
    text: {
      es: {
        q: 'El móvil va lento o la página se recarga sola',
        a: 'Es falta de memoria. Lee menos páginas a la vez.',
        steps: ['Pulsa «Pausar».', 'En «Opciones avanzadas», pon «Páginas a la vez» en 1.', 'Cierra otras apps y pulsa «Seguir convirtiendo».'],
      },
      en: {
        q: 'My phone gets slow or the page reloads by itself',
        a: 'It is running out of memory. Read fewer pages at a time.',
        steps: ['Press “Pause”.', 'In “Advanced options”, set “Pages at a time” to 1.', 'Close other apps and press “Carry on converting”.'],
      },
      ar: {
        q: 'الهاتف بطيء أو الصفحة تعيد التحميل وحدها',
        a: 'نفدت الذاكرة. اقرأ صفحات أقل في وقت واحد.',
        steps: ['اضغط «إيقاف مؤقت».', 'في «خيارات متقدمة»، اجعل «عدد الصفحات في وقت واحد» 1.', 'أغلق التطبيقات الأخرى واضغط «متابعة التحويل».'],
      },
    },
  },
  {
    id: 'sin-internet',
    topic: 'problems',
    related: ['instalar', 'se-sube'],
    text: {
      es: {
        q: '¿Funciona sin internet?',
        a: 'Sí, después de usarla una vez con conexión. Para leer páginas escaneadas, cada idioma se descarga la primera vez que lo usas.',
      },
      en: {
        q: 'Does it work without internet?',
        a: 'Yes, after using it once while online. To read scanned pages, each language is downloaded the first time you use it.',
      },
      ar: {
        q: 'هل يعمل من دون إنترنت؟',
        a: 'نعم، بعد استخدامه مرة واحدة مع اتصال. ولقراءة الصفحات الممسوحة، تُنزَّل كل لغة في أول مرة تستخدمها.',
      },
    },
  },
];
