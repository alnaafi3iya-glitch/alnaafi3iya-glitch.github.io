import unittest, base64, io, urllib.parse
from app import make_app
CONF={"BUCKET":"bucket","ENDPOINT":"https://example.test","ACCESS_KEY_ID":"fake","SECRET_ACCESS_KEY":"fake","REGION":"auto","HUB_USER":"admin","HUB_PASSWORD":"example-long-password-123","S3_ADDRESSING_STYLE":"virtual"}
KEY="ubayd-rabbihi/templates/ملخص المجلس.pptx"
class Repo:
    def __init__(self,cfg): pass
    def list(self,prefix):return [(KEY,4000000)],False
    def sign(self,key,expiry):
        assert key==KEY and expiry==3600
        return "https://example.test/file?token=a&expires=3600"
APP=make_app(Repo,lambda:CONF)
def call(path="/",method="GET",authenticated=True,data=None,app=APP,query=""):
    body=urllib.parse.urlencode(data or {}).encode()
    env={"PATH_INFO":path,"QUERY_STRING":query,"REQUEST_METHOD":method,"CONTENT_LENGTH":str(len(body)),"wsgi.input":io.BytesIO(body)}
    if authenticated:env["HTTP_AUTHORIZATION"]="Basic "+base64.b64encode(b"admin:example-long-password-123").decode()
    res={}
    def start(status,headers):res.update(status=status,headers=dict(headers))
    res["body"]=b"".join(app(env,start)).decode()
    return res
class Test(unittest.TestCase):
    def test_unauth(self):
        r=call(authenticated=False);self.assertTrue(r["status"].startswith("401"));self.assertNotIn(KEY,r["body"])
    def test_health(self):self.assertEqual(call("/health",authenticated=False)["body"],"ok")
    def test_list(self):
        r=call();self.assertIn(KEY,r["body"]);self.assertEqual(r["headers"]["Cache-Control"],"no-store")
    def test_link(self):
        r=call("/link","POST",data={"key":KEY,"expiry":"3600"});self.assertTrue(r["status"].startswith("200"));self.assertIn("token=a&amp;expires=3600",r["body"])
    def test_expiry(self):self.assertTrue(call("/link","POST",data={"key":KEY,"expiry":"999999"})["status"].startswith("400"))
    def test_post_requires_auth(self):self.assertTrue(call("/link","POST",False,{"key":KEY,"expiry":"3600"})["status"].startswith("401"))
    def test_no_write_endpoints(self):self.assertTrue(call("/delete","POST")["status"].startswith("404"))
    def test_missing_config(self):self.assertTrue(call(app=make_app(Repo,lambda:{**CONF,"HUB_PASSWORD":""}))["status"].startswith("503"))
    def test_error_hides_credentials(self):
        class BadRepo:
            def __init__(self,cfg):raise Exception("secret-example")
        r=call(app=make_app(BadRepo,lambda:CONF));self.assertTrue(r["status"].startswith("502"));self.assertNotIn("secret-example",r["body"])


    def test_reusable_template_assets(self):
        from pathlib import Path
        root=Path(__file__).with_name("factory-assets")
        names=["andalus-detailed.pptx","andalus-brief.docx","andalus-transcript.docx","andalus-detailed-preview.jpg","andalus-brief-preview.jpg","andalus-transcript-preview.jpg","ubayd-preview.jpg"]
        for name in names:
            with self.subTest(name=name):
                path="/factory-assets/"+name
                self.assertTrue(call(path,authenticated=False)["status"].startswith("401"))
                env={"PATH_INFO":path,"REQUEST_METHOD":"GET","HTTP_AUTHORIZATION":"Basic "+base64.b64encode(b"admin:example-long-password-123").decode(),"wsgi.input":io.BytesIO()}
                result={}
                data=b"".join(APP(env,lambda status,headers:result.update(status=status,headers=dict(headers))))
                self.assertTrue(result["status"].startswith("200"))
                self.assertEqual(data,(root/name).read_bytes())
                self.assertIn("private",result["headers"]["Cache-Control"])
                self.assertTrue(data.startswith(b"PK") if name.endswith((".pptx",".docx")) else data.startswith(b"\xff\xd8"))

class ProxyTests(unittest.TestCase):
    def make_proxy(self,repo=Repo):
        class FileRepo(repo):
            def fetch(self,key):
                assert key==KEY
                return b"PK-pilot-pptx"
        return make_app(FileRepo,lambda:{**CONF,"PUBLIC_DOMAIN":"example.up.railway.app"})
    def link(self,app):
        import re
        r=call("/link","POST",data={"key":KEY,"expiry":"3600"},app=app)
        self.assertTrue(r["status"].startswith("200"))
        return re.search(r"https://example\.up\.railway\.app(/f/[A-Za-z0-9_-]+\.pptx)",r["body"]).group(1)
    def test_proxy_get(self):
        app=self.make_proxy()
        path=self.link(app)
        r=call(path,authenticated=False,app=app)
        self.assertEqual(r["body"],"PK-pilot-pptx")
        self.assertIn("attachment",r["headers"]["Content-Disposition"])
    def test_proxy_head(self):
        app=self.make_proxy();path=self.link(app);r=call(path,"HEAD",False,app=app)
        self.assertEqual(r["body"],"");self.assertEqual(r["headers"]["Content-Length"],str(len(b"PK-pilot-pptx")))
    def test_invalid(self):
        app=self.make_proxy();self.assertTrue(call("/f/"+"a"*22+".pptx",authenticated=False,app=app)["status"].startswith("404"))
    def test_expired(self):
        from unittest.mock import patch
        app=self.make_proxy()
        with patch("app.time.time",return_value=1000): path=self.link(app)
        with patch("app.time.time",return_value=4601): self.assertTrue(call(path,authenticated=False,app=app)["status"].startswith("404"))
    def test_restart(self):
        path=self.link(self.make_proxy())
        self.assertTrue(call(path,authenticated=False,app=self.make_proxy())["status"].startswith("404"))
    def test_unauthorized_cannot_create(self):
        app=self.make_proxy()
        self.assertTrue(call("/link","POST",False,{"key":KEY,"expiry":"3600"},app)["status"].startswith("401"))

class PrefixTests(unittest.TestCase):
    def test_prefix_from_browser_form(self):
        other = "tajwid/templates/example.pptx"

        class FilteredRepo(Repo):
            def list(self, prefix):
                return [(key, 100) for key in (KEY, other) if key.startswith(prefix)], False

        app = make_app(FilteredRepo, lambda: CONF)
        for query, expected, excluded in (
            ("", [KEY], [other]),
            ("prefix=", [KEY, other], []),
            ("prefix=tajwid%2F", [other], [KEY]),
        ):
            with self.subTest(query=query):
                result = call(app=app, query=query)
                self.assertTrue(result["status"].startswith("200"))
                for key in expected:
                    self.assertIn(key, result["body"])
                for key in excluded:
                    self.assertNotIn(key, result["body"])


if __name__ == "__main__":
    unittest.main()
