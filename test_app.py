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
def call(path="/",method="GET",authenticated=True,data=None,app=APP):
    body=urllib.parse.urlencode(data or {}).encode()
    env={"PATH_INFO":path,"REQUEST_METHOD":method,"CONTENT_LENGTH":str(len(body)),"wsgi.input":io.BytesIO(body)}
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
if __name__=="__main__":unittest.main()
