# مستودع النافعية الرقمي — الاختبار الأول
خدمة قراءة فقط. تسرد الملفات في Storage Bucket الخاص بالمشروع وتولد رابط قراءة HTTPS مؤقتًا للملف المختار. لا ترفع أو تحذف أي ملف، ولا ترسل أي محتوى إلى منصات AI تلقائيًا.

## النشر
1. أنشئي مستودع GitHub خاصًا باسم naafiya-content-hub، ثم ارفعي الملفات الموجودة هنا إلى جذر المستودع.
2. في مشروع Railway القائم Naafiya-Content-Hub أضيفي خدمة GitHub Repo واختاري هذا المستودع.
3. داخل Variables للخدمة الجديدة أضيفي مراجع المتغيرات من المستودع reserved-keg:
BUCKET=${{reserved-keg.BUCKET}}
ENDPOINT=${{reserved-keg.ENDPOINT}}
ACCESS_KEY_ID=${{reserved-keg.ACCESS_KEY_ID}}
SECRET_ACCESS_KEY=${{reserved-keg.SECRET_ACCESS_KEY}}
REGION=${{reserved-keg.REGION}}
HUB_USER=admin
HUB_PASSWORD=كلمة مرور قوية لا تقل عن 16 حرفًا (لا تضع هذه العبارة نفسها)
S3_ADDRESSING_STYLE=virtual
4. إذا كانت صفحة Credentials للمستودع تصرح بأنه يستخدم path-style بدل virtual-hosted، اختاري S3_ADDRESSING_STYLE=path. لا تشاركي القيم السرية في المحادثة أو GitHub.
5. انشري الخدمة ثم من Settings > Networking > Public Networking أنشئي Domain. افتحي رابط HTTPS وسجلي الدخول.
6. اختاري ملفًا غير حساس، ثم مدة ساعة، واضغطي إنشاء رابط قراءة مؤقت. اختبري التنزيل في متصفح، ثم في منصة الذكاء المختارة. الرابط لحامله؛ لا تشاركيه علنًا.

لا يضمن هذا الاختبار أن منصات المحادثة تستطيع تنزيل ملفات PPTX الثنائية وتحريرها. لا ندمج التطبيق الحالي إلا بعد الاختبار الفعلي.

## فحص محلي
python3 -m unittest discover -v
الاختبار يستخدم مستودعًا وهميًا لا شبكة أو بيانات حقيقية. التحقق من Railway وS3 الحقيقي يتم بعد النشر.
