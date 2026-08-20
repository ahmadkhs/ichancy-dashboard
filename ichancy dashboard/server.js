const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const app = express();
const COOKIE_FILE = path.join(__dirname, 'cookie-store.json');

app.use(cors());
app.use(express.json({ limit: '10mb' }));
// خدمة ملفات الفرونت (index.html وغيره) من نفس السيرفر
app.use(express.static(__dirname));

// تحميل الكوكي من الملف إن وجد (بينجو من فقدان القيمة عند أي إعادة تشغيل للسيرفر)
// وإلا من متغير بيئة COOKIE، وإلا القيمة الافتراضية
function loadCookie() {
    try {
        if (fs.existsSync(COOKIE_FILE)) {
            const data = JSON.parse(fs.readFileSync(COOKIE_FILE, 'utf8'));
            if (data.cookie) return data.cookie;
        }
    } catch (e) {
        console.error("⚠️ تعذر قراءة ملف الكوكي:", e.message);
    }
    return process.env.COOKIE || 'PHPSESSID_3a07edcde6f57a008f3251235df79776a424dd7623e40d4250e37e4f1f15fadf=f6010385d9c7a01965b002bbc9e759de';
}

function saveCookie(cookie) {
    try {
        fs.writeFileSync(COOKIE_FILE, JSON.stringify({ cookie, updatedAt: new Date().toISOString() }));
    } catch (e) {
        console.error("⚠️ تعذر حفظ ملف الكوكي:", e.message);
    }
}

let globalCookie = loadCookie();

// Endpoint لتحديث الكوكي ديناميكياً من اللوحة
app.post('/api/update-cookie', (req, res) => {
    const { newCookie } = req.body;
    if (newCookie) {
        if (newCookie.startsWith('PHPSESSID_')) {
            globalCookie = newCookie;
        } else {
            globalCookie = `PHPSESSID_3a07edcde6f57a008f3251235df79776a424dd7623e40d4250e37e4f1f15fadf=${newCookie}`;
        }
        saveCookie(globalCookie);
        console.log("✅ تم تحديث الكوكي بنجاح");
        return res.json({ success: true, cookie: globalCookie });
    }
    return res.status(400).json({ success: false, error: "رمز الكوكي غير صالح" });
});

// نقطة فحص سريعة للتأكد إن السيرفر شغال (مفيدة بعد الرفع)
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', cookieSet: !!globalCookie });
});

// Endpoint الـ Proxy الرئيسي
app.post('/api/proxy', async (req, res) => {
    let { targetUrl, token, payload, customHeaders } = req.body;

    if (!targetUrl) {
        return res.status(400).json({ error: "targetUrl is required" });
    }

    const headers = {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Cookie': globalCookie,
        'Referer': 'https://agents.ichancy100.com/reports/productsReport/users',
        'Origin': 'https://agents.ichancy100.com',
        'X-Requested-With': 'XMLHttpRequest',
        ...(customHeaders || {})
    };

    if (token && !headers['Authorization']) {
        headers['Authorization'] = `Bearer ${token}`;
    }

    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 30000);

        let response = await fetch(targetUrl, {
            method: 'POST',
            headers: headers,
            body: JSON.stringify(payload || {}),
            signal: controller.signal
        });

        clearTimeout(timeoutId);

        const rawText = await response.text();
        let data;
        try {
            data = JSON.parse(rawText);
        } catch (parseErr) {
            console.error("❌ الرد مش JSON. الحالة:", response.status, "| أول جزء من الرد:", rawText.slice(0, 400));
            return res.status(502).json({
                error: "الموقع الهدف رجّع صفحة مش بيانات (ممكن يكون حظر أمني)",
                targetStatus: response.status,
                preview: rawText.slice(0, 400)
            });
        }
        res.status(response.status).json(data);
    } catch (err) {
        console.error("❌ Proxy error:", err.message);
        res.status(500).json({ error: err.message });
    }
});

// PORT من متغير البيئة (الاستضافات السحابية بتحدده تلقائياً) وإلا 3000 محلياً
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`🚀 السيرفر شغال تمام على البورت: ${PORT}`);
});
