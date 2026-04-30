// server.js (smart-ocr-backend)
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const { GoogleGenerativeAI } = require('@google/generative-ai');

const app = express();
app.use(cors()); // อนุญาตให้ React ติดต่อได้
app.use(express.json()); // อนุญาตให้รับส่งข้อมูล JSON

// --- ตั้งค่า Gemini AI ---
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" }); 

// --- ตั้งค่า Multer (เก็บไฟล์ชั่วคราวใน Memory) ---
const upload = multer({ storage: multer.memoryStorage() });

// --- API Endpoint: รับไฟล์และส่งให้ Gemini สกัดข้อมูล ---
// --- API Endpoint: รับไฟล์และส่งให้ Gemini สกัดข้อมูล ---
app.post('/api/ocr', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'ไม่พบไฟล์' });
    }

    // เตรียมไฟล์ภาพ/PDF เพื่อส่งให้ AI
    const filePart = {
      inlineData: {
        data: req.file.buffer.toString("base64"),
        mimeType: req.file.mimetype
      }
    };

    // (ใส่ Prompt หรือคำสั่งให้ AI ของคุณตรงนี้)
    const prompt = `
      Extract the following information from the receipt/invoice:
      - invoiceNo (string)
      - date (string, format YYYY-MM-DD)
      - taxId (string)
      - customer (string)
      - service (number, subtotal amount before vat)
      - vatAmount (number, 7% VAT amount)  // <--- เพิ่มบรรทัดนี้ให้ AI หา VAT มาให้
      Return strictly ONLY a JSON array of objects.
    `;
    let responseText = "";
    let retries = 3; // ⭐️ ตั้งค่าให้ลองฮึดสู้สูงสุด 3 รอบ
    let delay = 2000; // ⭐️ ถ้ารอบแรกพลาด ให้รอ 2 วินาที

    // --- เริ่มกระบวนการ Auto-Retry ---
    for (let i = 0; i < retries; i++) {
      try {
        console.log(`กำลังส่งข้อมูลให้ AI (พยายามครั้งที่ ${i + 1}/${retries})...`);
        
        // ส่งคำสั่งไปที่ Gemini
        const result = await model.generateContent([prompt, filePart]);
        responseText = result.response.text();
        
        console.log("✅ AI ประมวลผลสำเร็จ!");
        break; // ถ้าสำเร็จแล้ว ให้ "เบรก" ออกจากลูปวนซ้ำทันที

      } catch (error) {
        // ถ้าเป็น Error 503 (คิวเต็ม) และยังไม่เกินโควต้าลองซ้ำ
        if (error.status === 503 && i < retries - 1) {
          console.log(`⚠️ [503] เซิร์ฟเวอร์ AI คิวเต็ม! กำลังรอ ${delay/1000} วินาทีเพื่อลองใหม่...`);
          
          // สั่งให้โค้ดหยุดพักตามเวลาที่กำหนด (เช่น 2 วินาที)
          await new Promise(resolve => setTimeout(resolve, delay));
          
          delay *= 2; // รอบต่อไปถ้ายากขึ้น ให้เพิ่มเวลารอเป็น 2 เท่า (Exponential Backoff)
        } else {
          // ถ้าเป็น Error อื่นๆ หรือพยายามครบ 3 รอบแล้วยังไม่ได้ ให้ยอมแพ้และโยน Error ทิ้ง
          throw error; 
        }
      }
    }
    // --- จบกระบวนการ Auto-Retry ---

    // แปลงข้อความที่ AI คายออกมาให้เป็น JSON
    let cleanJson = responseText.replace(/```json/g, '').replace(/```/g, '').trim();
    const jsonData = JSON.parse(cleanJson);

    res.json(jsonData);

  } catch (err) {
    console.error("OCR API Error (หลังพยายามแล้ว):", err);
    res.status(500).json({ error: 'AI เซิร์ฟเวอร์ไม่ตอบสนอง กรุณาลองใหม่ในภายหลัง' });
  }
});

// --- เริ่มรันเซิร์ฟเวอร์ ---

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});