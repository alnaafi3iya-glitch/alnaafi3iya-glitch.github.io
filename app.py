"""Private Railway Bucket link pilot. No data uploads/deletions or AI calls."""
import os, base64, hmac, html, json, urllib.parse, time, secrets, threading, mimetypes, re
from http import HTTPStatus
from pathlib import Path

FACTORY_TEMPLATE = "ubayd-rabbihi/templates/ملخص المجلس فارغ - دورة شرح منظومة عبيد ربه.pptx"

MAX_BODY = 16384
MAX_OBJECTS = 1000
MAX_PROXY_BYTES = 10 * 1024 * 1024
MAX_LINKS = 100
EXPIRIES = {900, 3600, 21600, 86400}
CSS = """
*{box-sizing:border-box}body{margin:0;background:#f3f7fa;color:#183848;font:16px/1.65 Arial,Tahoma,sans-serif}header{background:#086288;color:white;padding:24px}main{max-width:1050px;margin:20px auto;padding:0 15px}section{background:white;border:1px solid #d4e2ea;border-radius:13px;padding:20px;margin-bottom:15px}h1,h2{margin:0 0 10px}h2{color:#086288}label{font-weight:bold;display:block;margin-top:10px}input,select,button,textarea{font:inherit;padding:9px;border:1px solid #bfd2df;border-radius:8px;max-width:100%}input,select,textarea{width:100%}button{cursor:pointer;background:#086288;color:white;min-height:44px;margin-top:8px}a{color:#086288}small{color:#557384}.file{border-top:1px solid #e1ecf2;padding:12px 0;overflow-wrap:anywhere}.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.row form{display:flex;gap:7px;align-items:center;flex-wrap:wrap}.row select{width:auto}.alert{background:#fff2cb;padding:12px;border-radius:8px}textarea{direction:ltr;min-height:95px}.good{background:#e0f0ec;padding:12px;border-radius:8px}@media(max-width:600px){header,section{padding:14px}.row{display:block}.row form{display:block}.row select{width:100%}}
"""

def esc(value): return html.escape(str(value), quote=True)

def render(title, content):
    return f'''<!doctype html><html dir="rtl" lang="ar"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><title>{esc(title)} | النافعية</title><style>{CSS}</style><header><h1>مستودع النافعية الرقمي</h1><small style="color:#fff">اختبار الوصول إلى ملفات Railway بروابط مؤقتة</small></header><main>{content}</main></html>'''

def response(start, status, body, content_type="text/html; charset=utf-8", extra=()):
    data=body.encode("utf-8") if isinstance(body,str) else body
    headers=[("Content-Type",content_type),("Content-Length",str(len(data))),("Cache-Control","no-store"),("Referrer-Policy","no-referrer"),("X-Content-Type-Options","nosniff"),("X-Frame-Options","DENY"),("Content-Security-Policy","default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'")]
    replacements = {key.lower() for key, _ in extra}
    start(f"{status} {HTTPStatus(status).phrase}", [(key,value) for key,value in headers if key.lower() not in replacements]+list(extra))
    return [data]

def env_config():
    names=("BUCKET","ENDPOINT","ACCESS_KEY_ID","SECRET_ACCESS_KEY")
    cfg={n:os.environ.get(n,"") for n in names}
    cfg["REGION"]=os.environ.get("REGION","auto")
    cfg["HUB_USER"]=os.environ.get("HUB_USER","admin")
    cfg["HUB_PASSWORD"]=os.environ.get("HUB_PASSWORD","")
    cfg["S3_ADDRESSING_STYLE"]=os.environ.get("S3_ADDRESSING_STYLE","virtual")
    cfg["PUBLIC_DOMAIN"]=os.environ.get("RAILWAY_PUBLIC_DOMAIN","")
    return cfg

class S3Repository:
    def __init__(self,cfg):
        import boto3
        from botocore.config import Config
        self.bucket=cfg["BUCKET"]
        self.s3=boto3.client("s3", endpoint_url=cfg["ENDPOINT"], region_name=cfg["REGION"],
            aws_access_key_id=cfg["ACCESS_KEY_ID"],aws_secret_access_key=cfg["SECRET_ACCESS_KEY"],
            config=Config(signature_version="s3v4",s3={"addressing_style":cfg["S3_ADDRESSING_STYLE"]},connect_timeout=5,read_timeout=15,retries={"max_attempts":2}))
    def list(self,prefix):
        result=self.s3.list_objects_v2(Bucket=self.bucket,Prefix=prefix,MaxKeys=MAX_OBJECTS)
        objects=[(x["Key"],x["Size"]) for x in result.get("Contents",[]) if not x["Key"].endswith("/")]
        return objects,bool(result.get("IsTruncated"))
    def fetch(self,key):
        meta=self.s3.head_object(Bucket=self.bucket,Key=key)
        if meta.get("ContentLength",MAX_PROXY_BYTES+1)>MAX_PROXY_BYTES: raise ValueError("size")
        obj=self.s3.get_object(Bucket=self.bucket,Key=key)
        stream=obj["Body"]
        try:data=stream.read(MAX_PROXY_BYTES+1)
        finally:stream.close()
        if len(data)>MAX_PROXY_BYTES:raise ValueError("size")
        return data
    def sign(self,key,expiry):
        self.s3.head_object(Bucket=self.bucket,Key=key)
        return self.s3.generate_presigned_url("get_object",Params={"Bucket":self.bucket,"Key":key},ExpiresIn=expiry)

def authorized(env,cfg):
    value=env.get("HTTP_AUTHORIZATION","")
    if not value.startswith("Basic "): return False
    try:
        raw=base64.b64decode(value[6:],validate=True).decode("utf-8")
        name,pw=raw.split(":",1)
        return hmac.compare_digest(name.encode(),cfg["HUB_USER"].encode()) and hmac.compare_digest(pw.encode(),cfg["HUB_PASSWORD"].encode())
    except (ValueError,UnicodeError):return False

def make_app(repository_factory=S3Repository,config_factory=env_config):
    # Random read-only capabilities; memory-only, bounded, fail closed on restart.
    links={}; lock=threading.Lock()
    def prune(now):
        for token in list(links):
            if links[token][1]<=now:del links[token]
    def app(env,start):
        cfg=config_factory()
        method=env.get("REQUEST_METHOD","GET")
        path=env.get("PATH_INFO","/")
        if path=="/health":
            return response(start,200,"ok","text/plain; charset=utf-8")
        if len(cfg["HUB_PASSWORD"])<16 or not all(cfg[k] for k in ("BUCKET","ENDPOINT","ACCESS_KEY_ID","SECRET_ACCESS_KEY")):
            return response(start,503,render("الإعداد غير مكتمل", "<section>إعدادات الخدمة غير مكتملة. أضيفي متغيرات المستودع وكلمة مرور لا تقل عن 16 حرفًا.</section>"))
        if path.startswith("/f/") and method in ("GET","HEAD"):
            match=re.fullmatch(r"/f/([A-Za-z0-9_-]{22})(\.[A-Za-z0-9]{1,10})?",path)
            if not match:return response(start,404,"Not found","text/plain; charset=utf-8")
            now=time.time()
            with lock:
                prune(now)
                entry=links.get(match.group(1))
            if not entry:return response(start,404,"Link expired or not found","text/plain; charset=utf-8")
            key,expires=entry
            try:
                data=repository_factory(cfg).fetch(key)
                mime=mimetypes.guess_type(key)[0] or "application/octet-stream"
                # Never serve active HTML/SVG/JS inline on the authenticated origin.
                safe_inline={"text/plain","application/pdf","application/json",
                    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}
                if mime not in safe_inline:mime="application/octet-stream"
                name=key.rsplit("/",1)[-1]
                disposition="attachment; filename*=UTF-8''"+urllib.parse.quote(name,safe="")
                if method=="HEAD":
                    start("200 OK",[("Content-Type",mime),("Content-Length",str(len(data))),("Cache-Control","no-store"),("Content-Disposition",disposition),("X-Content-Type-Options","nosniff"),("Referrer-Policy","no-referrer"),("Content-Security-Policy","default-src 'none'; sandbox")])
                    return [b""]
                return response(start,200,data,mime,extra=[("Content-Disposition",disposition)])
            except ValueError:return response(start,413,"File exceeds pilot limit","text/plain; charset=utf-8")
            except Exception:return response(start,502,"File unavailable","text/plain; charset=utf-8")
        if method=="GET" and path.startswith("/factory-assets/"):
            name=path.rsplit("/",1)[-1]
            if name in {"school-logo.png","ornament.png","icon-180.png","icon-192.png","icon-512.png","manifest.webmanifest"} and path=="/factory-assets/"+name:
                try:
                    data=Path(__file__).with_name("factory-assets").joinpath(name).read_bytes()
                    mime="application/manifest+json" if name.endswith(".webmanifest") else "image/png"
                    return response(start,200,data,mime,extra=[("Cache-Control","public, max-age=3600")])
                except OSError:
                    return response(start,404,"Not found","text/plain; charset=utf-8")
        if not authorized(env,cfg):
            return response(start,401,render("تسجيل الدخول","<section>سجلي الدخول للوصول إلى الملفات الخاصة.</section>"),extra=[("WWW-Authenticate",'Basic realm="Naafiya Hub", charset="UTF-8"')])
        if method=="GET" and path.startswith("/factory-assets/"):
            name=path.rsplit("/",1)[-1]
            allowed={"andalus-detailed.pptx":"application/vnd.openxmlformats-officedocument.presentationml.presentation",
                     "andalus-brief.docx":"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                     "andalus-transcript.docx":"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                     "andalus-detailed-preview.jpg":"image/jpeg","andalus-brief-preview.jpg":"image/jpeg",
                     "andalus-transcript-preview.jpg":"image/jpeg","ubayd-preview.jpg":"image/jpeg"}
            if name in allowed and path=="/factory-assets/"+name:
                try:
                    data=Path(__file__).with_name("factory-assets").joinpath(name).read_bytes()
                    return response(start,200,data,allowed[name],extra=[("Cache-Control","private, max-age=3600")])
                except OSError:
                    return response(start,404,"Not found","text/plain; charset=utf-8")
        if method=="GET" and path in ("/factory","/factory-template"):
            try:
                if path=="/factory":
                    page = Path(__file__).with_name("factory.html").read_bytes()
                    policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; manifest-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
                    return response(start,200,page,extra=[("Content-Security-Policy",policy)])
                data = repository_factory(cfg).fetch(FACTORY_TEMPLATE)
                return response(start,200,data,"application/vnd.openxmlformats-officedocument.presentationml.presentation")
            except Exception:
                return response(start,502,"تعذر فتح المصنع أو استرجاع القالب.")
        if not ((path=="/" and method=="GET") or (path=="/link" and method=="POST")):
            return response(start,404,render("غير موجود","<section>الصفحة غير موجودة.</section>"))
        try:
            repo=repository_factory(cfg)
            if path=="/":
                query=urllib.parse.parse_qs(env.get("QUERY_STRING",""),keep_blank_values=True,max_num_fields=5)
                prefix=query.get("prefix",["ubayd-rabbihi/"])[0]
                if len(prefix)>1024:raise ValueError()
                objects,truncated=repo.list(prefix)
                rows=[]
                for key,size in objects:
                    rows.append(f'''<div class="file"><b>{esc(key)}</b><br><small>{size/1024/1024:.2f} MB</small><div class="row"><form method="post" action="/link"><input type="hidden" name="key" value="{esc(key)}"><select name="expiry" aria-label="مدة الصلاحية"><option value="900">15 دقيقة</option><option value="3600" selected>ساعة</option><option value="21600">6 ساعات</option><option value="86400">24 ساعة</option></select><button type="submit">إنشاء رابط قراءة مؤقت</button></form></div></div>''')
                note='<p class="alert">نعرض أول 1000 عنصر فقط؛ ضيّقي المسار للوصول إلى بقية الملفات.</p>' if truncated else ""
                body=f'''<section><p><a href="/factory">فتح مصنع المحتوى التعليمي</a></p><h2>ملفات المستودع</h2><form method="get" action="/"><label for="prefix">مسار المجلد — اتركيه فارغًا لعرض الجميع</label><input id="prefix" name="prefix" dir="ltr" value="{esc(prefix)}"><button>عرض الملفات</button></form><p class="good">الاتصال بالمستودع نجح. عدد الملفات الظاهرة: {len(objects)}</p>{note}<p class="alert">الروابط تمنح أي شخص يملكها حق قراءة الملف حتى انتهاء صلاحيتها. اختبري ملفًا غير حساس فقط. لا يرفع هذا التطبيق ملفات أو يحذفها.</p>{"".join(rows) or "<p>لا توجد ملفات في هذا المسار.</p>"}</section>'''
                return response(start,200,render("الملفات",body))
            length=int(env.get("CONTENT_LENGTH") or "0")
            if not 0<length<=MAX_BODY:return response(start,400,render("طلب غير صالح","<section>الطلب غير صالح.</section>"))
            form=urllib.parse.parse_qs(env["wsgi.input"].read(length).decode("utf-8"),max_num_fields=4)
            key=form.get("key",[""])[0];expiry=int(form.get("expiry",["0"])[0])
            if not key or len(key.encode("utf-8"))>1024 or expiry not in EXPIRIES:return response(start,400,render("طلب غير صالح","<section>اختاري ملفًا ومدة صلاحية صحيحة.</section>"))
            url=repo.sign(key,expiry)
            if urllib.parse.urlsplit(url).scheme!="https":raise ValueError("non-https link")
            short=""
            domain=cfg.get("PUBLIC_DOMAIN","")
            if re.fullmatch(r"[A-Za-z0-9.-]+\.railway\.app",domain):
                token=secrets.token_urlsafe(16)
                now=time.time()
                with lock:
                    prune(now)
                    if len(links)>=MAX_LINKS:links.pop(next(iter(links)))
                    links[token]=(key,now+min(expiry,3600))
                ext=os.path.splitext(key)[1]
                if not re.fullmatch(r"\.[A-Za-z0-9]{1,10}",ext):ext=""
                short="https://"+domain+"/f/"+token+ext
            proxy_html=(f'<hr><h2>رابط قصير لاختبار منصات الذكاء</h2><p>يُقدّم الملف مباشرة من نطاق التطبيق، دون إعادة توجيه إلى رابط التخزين الطويل. لمدة لا تتجاوز ساعة، وبحد 10 MB، وقد ينتهي عند إعادة تشغيل الخدمة.</p><textarea readonly aria-label="الرابط القصير">{esc(short)}</textarea><p><a rel="noopener noreferrer" target="_blank" href="{esc(short)}">اختبار تنزيل الرابط القصير</a></p>' if short else '<p class="alert">لم يتم إنشاء الرابط القصير: لم يتوفر نطاق Railway العام في متغير RAILWAY_PUBLIC_DOMAIN.</p>')
            content=f'''<section><h2>رابط الملف المؤقت</h2><p><b>{esc(key)}</b></p><p>الصلاحية: {expiry//60} دقيقة. الرابط للقراءة فقط.</p><label for="url">انسخي الرابط</label><textarea id="url" readonly>{esc(url)}</textarea><p><a rel="noopener noreferrer" target="_blank" href="{esc(url)}">فتح الرابط والتحقق من التنزيل</a></p><p class="alert">لا تشاركي الرابط إلا مع المنصة المختارة، ولا تضعيه في مجموعة أو مكان عام. قدرة المنصة على قراءة الملف الأصلي تحتاج إلى اختبار مستقل.</p>{proxy_html}<a href="/">العودة إلى الملفات</a></section>'''
            return response(start,200,render("رابط جاهز",content))
        except (ValueError,UnicodeError):
            return response(start,400,render("طلب غير صالح","<section>تعذر معالجة الطلب. راجعي المسار أو الإعدادات.</section>"))
        except Exception:
            # Never return credentials, signed URLs or provider errors to the browser.
            return response(start,502,render("تعذر الاتصال","<section>تعذر الاتصال بالمستودع أو قراءة الملف. راجعي ربط المتغيرات وإعداد نمط عنوان S3 في Railway، ثم أعيدي المحاولة.</section>"))
    return app

application=make_app()
if __name__=="__main__":
    from wsgiref.simple_server import make_server
    with make_server("0.0.0.0",int(os.environ.get("PORT","8080")),application) as httpd:httpd.serve_forever()
