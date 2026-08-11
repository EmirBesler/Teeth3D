from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
import cv2
import os
import numpy as np

app = FastAPI(title="Teeth3D Vision API")

# API İstek Modeli (İstemciden gelecek veri yapısı)
class ExtractionRequest(BaseModel):
    video_path: str

# 📍 ANA ÇIKTI DİZİNİ (Karelerin Kaydedileceği Hedef Klasör)
PICTURES_BASE_DIR = r"C:\Users\EmirB\OneDrive\Masaüstü\Bitirme Projesi\Diş Projesine Dair Her şey\Teeth3D\ASP API\Teeth3DASPBackend\Teeth3DASPBackend\Uploads\Pictures"

@app.post("/extract")
def extract_frames(request: ExtractionRequest):
    video_path = request.video_path

    # 1. Dizin ve Dosya Bütünlüğü Kontrolü
    if not os.path.exists(video_path):
        raise HTTPException(status_code=404, detail="[HATA] Belirtilen dizinde kaynak video dosyası bulunamadı.")

    # 2. Görüntü Akışının (Video Stream) Başlatılması
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise HTTPException(status_code=500, detail="[HATA] Video dosyası okunamadı veya format desteklenmiyor.")

    # Toplam kare (frame) sayısının hesaplanması
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    
    # Modelleme için minimum kare sayısı doğrulaması
    if total_frames < 30:
        cap.release()
        raise HTTPException(status_code=400, detail="[UYARI] Video süresi yetersiz. 3D rekonstrüksiyon için minimum 30 karelik veri gereklidir.")

    # 3. Çıktı Dizinlerinin Oluşturulması
    video_name = os.path.splitext(os.path.basename(video_path))[0]
    output_dir = os.path.join(PICTURES_BASE_DIR, video_name)
    
    os.makedirs(output_dir, exist_ok=True)

    # ==========================================
    # OPTİMİZASYON 1: Cihaz Yönelimi (Orientation) Verisinin Okunması
    # ==========================================
    rotation_angle = cap.get(cv2.CAP_PROP_ORIENTATION_META)

    # ==========================================
    # OPTİMİZASYON 2: Gama Düzeltmesi (Gamma Correction) ve Parlama Azaltma
    # ==========================================
    gamma = 1.8  
    lookUpTable = np.empty((1, 256), np.uint8)
    for j in range(256):
        lookUpTable[0, j] = np.clip(pow(j / 255.0, gamma) * 255.0, 0, 255)

    # 4. Eşit Aralıklarla Zaman Çizelgesi (Uniform Frame Sampling) Oluşturma
    frame_indices = [int(i * (total_frames / 30)) for i in range(30)]
    extracted_count = 0

    # 5. Kare Çıkarım (Frame Extraction) Döngüsü
    for i, target_frame in enumerate(frame_indices):
        cap.set(cv2.CAP_PROP_POS_FRAMES, target_frame)
        ret, frame = cap.read()
        
        if ret:
            # --- Cihaz Yönelimine Göre Görüntüyü Döndürme (Rotation Calibration) ---
            if rotation_angle == 90:
                frame = cv2.rotate(frame, cv2.ROTATE_90_CLOCKWISE)
            elif rotation_angle == 180:
                frame = cv2.rotate(frame, cv2.ROTATE_180)
            elif rotation_angle == 270:
                frame = cv2.rotate(frame, cv2.ROTATE_90_COUNTERCLOCKWISE)

            # --- Look-Up Table (LUT) ile Gama Düzeltmesinin Uygulanması ---
            frame = cv2.LUT(frame, lookUpTable)

            # --- Unicode (UTF-8) Destekli Dosya Kaydetme (NumPy I/O İşlemi) ---
            frame_path = os.path.join(output_dir, f"{i:05d}.jpg")
            is_success, im_buf_arr = cv2.imencode(".jpg", frame)
            if is_success:
                im_buf_arr.tofile(frame_path)
                extracted_count += 1

    # İşlem tamamlandı, bellek sızıntısını önlemek için I/O akışını kapat
    cap.release()

    return {
        "success": True, 
        "message": f"İşlem başarılı. Gama ve yönelim kalibrasyonu yapılmış {extracted_count} adet çerçeve belirtilen dizine kaydedildi.",
        "output_folder": output_dir
    }

if __name__ == "__main__":
    import uvicorn
    # Mikroservis Port Yapılandırması (Servis çakışmalarını önlemek adına Port 8003 tahsis edilmiştir)
    uvicorn.run(app, host="0.0.0.0", port=8003)