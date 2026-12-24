import io, os, unittest
from unittest.mock import patch
from fastapi.testclient import TestClient
from reportlab.pdfgen import canvas
import main

def pdf():
    b=io.BytesIO(); c=canvas.Canvas(b);c.drawString(60,700,'The fictional Cedar Lab opens at 09:30 on Saturdays.');c.showPage();c.drawString(60,700,'Visitors must book ahead.');c.save();return b.getvalue()
class RAGTests(unittest.TestCase):
    def setUp(self):
        main.sessions.clear();main.rates.clear(); self.client=TestClient(main.app)
    def test_demo_retrieval(self):
        r=self.client.post('/api/ask',json={'question':'What time does Cedar Lab open on Saturdays?','source':'docs'}).json();self.assertEqual(r['citations'][0]['page'],1);self.assertIn('09:30',r['citations'][0]['text']);self.assertFalse(r['verified'])
    def test_no_match(self):
        r=self.client.post('/api/ask',json={'question':'What is the entry fee?','source':'docs'}).json();self.assertEqual(r['citations'],[])
    @patch.dict(os.environ,{'ALLOW_UPLOADS':'true'})
    def test_pdf_session_isolation(self):
        other=TestClient(main.app);self.client.get('/api/status');r=self.client.post('/api/upload',files={'file':('my.pdf',pdf(),'application/pdf')});self.assertEqual(r.status_code,200);self.assertEqual(r.json()['chunks'],2);self.assertEqual(other.get('/api/status').json()['document'],'Cedar Lab sample.pdf');self.assertEqual(self.client.get('/api/status').json()['document'],'my.pdf')
    def test_upload_disabled(self):
        with patch.dict(os.environ,{'ALLOW_UPLOADS':'false'}): self.assertEqual(self.client.post('/api/upload',files={'file':('my.pdf',pdf(),'application/pdf')}).status_code,403)
    def test_citation_validation(self):
        with patch.object(main,'cfg',return_value=True),patch.object(main,'cf',return_value={'choices':[{'message':{'content':'{"answer":"09:30","citations":[{"id":"d1","quote":"opens at 09:30 on Saturdays"}]}'}}]}):
            self.assertTrue(main.checked_answer('when?',main.DEMO)['verified'])
        with patch.object(main,'cfg',return_value=True),patch.object(main,'cf',return_value={'choices':[{'message':{'content':'{"answer":"09:30","citations":[{"id":"d9","quote":"invented source"}]}'}}]}):
            self.assertFalse(main.checked_answer('when?',main.DEMO)['verified'])
    def test_no_automatic_web_without_consent(self):
        with patch.dict(os.environ,{'TAVILY_API_KEY':'test'}),patch.object(main,'web_search') as web:
            self.client.post('/api/ask',json={'question':'latest weather','source':'auto'});web.assert_not_called()
if __name__=='__main__':unittest.main()
