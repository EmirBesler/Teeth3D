import os
import cv2
import numpy as np
import torch
import gc
import json
import shutil
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
from pydantic import BaseModel

# ==========================================
# SAM 2.1 MODEL İÇE AKTARIMLARI
# ==========================================
from sam2.build_sam import build_sam2_video_predictor

# ==========================================
# DİZİN YAPILANDIRMASI (HEDEF KLASÖRLER)
# ==========================================
TARGET_SEGMENTATION_DIR = r"C:\Users\EmirB\OneDrive\Masaüstü\Bitirme Projesi\Diş Projesine Dair Her şey\Teeth3D\ASP API\Teeth3DASPBackend\Teeth3DASPBackend\Uploads\SegmentationPictures"

predictor = None

# API İstek Modeli (İstemciden gelecek veri yapısı)
class SegmentationRequest(BaseModel):
    folder_path: str   # Örn: C:\...\Uploads\Pictures\video_adi
    points_json: str   # Örn: "[[500, 500]]"

# ==========================================
# 1. SAM 2.1 MODELİNİN BELLEĞE YÜKLENMESİ
# ==========================================
@asynccontextmanager
async def lifespan(app: FastAPI):
    global predictor
    print("\n" + "="*50)
    print("--- [ADIM 1] SAM 2.1 Video Tahmin Modeli Başlatılıyor... ---")
    
    sam2_checkpoint = "sam2.1_hiera_large.pt"
    model_cfg = "configs/sam2.1/sam2.1_hiera_l.yaml"
    
    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"--- [ADIM 2] Model {device.upper()} donanımına aktarılıyor... ---")
    
    try:
        predictor = build_sam2_video_predictor(model_cfg, sam2_checkpoint, device=device)
        print("--- [BAŞARILI] SAM 2.1 Modeli Göreve Hazır. İstek Bekleniyor. ---")
    except Exception as e:
        print(f"[HATA] Model yüklenemedi. Konfigürasyon ve dosya yollarını kontrol ediniz. Detay: {e}")
    print("="*50 + "\n")
    yield
    print("--- [SİSTEM] SAM 2.1 Modeli bellekten temizleniyor... ---")

app = FastAPI(title="SAM 2.1 Video Tracking Core", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ==========================================
# 2. ANA SÜREÇ: OTOMATİK VİDEO SEGMENTASYONU
# ==========================================
@app.post("/segment-video")
async def segment_video(request: SegmentationRequest):
    if predictor is None:
        raise HTTPException(status_code=503, detail="SAM 2.1 modeli henüz yüklenmedi veya başlatılamadı.")

    input_folder = request.folder_path

    # Dizin Kontrolü: Kaynak klasör mevcut mu?
    if not os.path.exists(input_folder):
        raise HTTPException(status_code=404, detail=f"Kaynak dizin bulunamadı: {input_folder}")

    try:
        # ---------------------------------------------------------
        # [AŞAMA 1] Çıktı Dizininin Hazırlanması
        # ---------------------------------------------------------
        folder_name = os.path.basename(input_folder.rstrip("\\/"))
        output_dir = os.path.join(TARGET_SEGMENTATION_DIR, folder_name)
        
        if os.path.exists(output_dir): 
            shutil.rmtree(output_dir)
        os.makedirs(output_dir, exist_ok=True)

        # ---------------------------------------------------------
        # [AŞAMA 2] Koordinat (Prompt) Verilerinin Ayrıştırılması
        # ---------------------------------------------------------
        try:
            coords = json.loads(request.points_json)
            points_array = np.array(coords, dtype=np.float32)
            labels_array = np.ones(len(coords), dtype=np.int32) 
        except Exception:
            raise HTTPException(status_code=400, detail="Sağlanan koordinat noktaları geçersiz JSON formatında.")

        # ---------------------------------------------------------
        # [AŞAMA 3] Görüntü Karelerinin Sıralanması
        # ---------------------------------------------------------
        valid_extensions = ('.jpg', '.jpeg', '.png')
        frame_names = sorted([f for f in os.listdir(input_folder) if f.lower().endswith(valid_extensions)])
        
        if not frame_names:
            raise HTTPException(status_code=400, detail="Belirtilen dizinde geçerli formatta görüntü bulunamadı.")
            
        print(f"--- [BİLGİ] Kaynak dizinden {len(frame_names)} adet görüntü karesi tarandı. ---")

        # ---------------------------------------------------------
        # [AŞAMA 4] SAM 2.1 Çıkarım (Inference) Durumunun Başlatılması
        # ---------------------------------------------------------
        inference_state = predictor.init_state(video_path=input_folder)
        
        # ---------------------------------------------------------
        # [AŞAMA 5] Hedefin İlk Karede (Frame 0) İşaretlenmesi
        # ---------------------------------------------------------
        print("--- [BİLGİ] Maskeleme işlemi referans kare (Frame 0) üzerinden başlatılıyor... ---")
        _, out_obj_ids, out_mask_logits = predictor.add_new_points_or_box(
            inference_state=inference_state,
            frame_idx=0,
            obj_id=1, 
            points=points_array,
            labels=labels_array,
        )
        
        # ---------------------------------------------------------
        # [AŞAMA 6] Video Propagasyonu ve Arka Plan İzolasyonu
        # ---------------------------------------------------------
        print("--- [BİLGİ] Nesne takibi yapılıyor ve arka plan izole ediliyor... ---")
        for out_frame_idx, out_obj_ids, out_mask_logits in predictor.propagate_in_video(inference_state):
            # Maske sınırlarının belirlenmesi (Logit değeri 0.0'dan büyük olan bölgeler)
            mask = (out_mask_logits[0, 0] > 0.0).cpu().numpy()
            
            frame_path = os.path.join(input_folder, frame_names[out_frame_idx])
            
            # NumPy ile dosya okuma (UTF-8 / Karakter seti destekli çözüm)
            image = cv2.imdecode(np.fromfile(frame_path, dtype=np.uint8), cv2.IMREAD_COLOR)
            
            # Arka planı siyah (0) yaparak sadece maskelenen bölgeyi koruma
            clean_image = np.zeros_like(image)
            clean_image[mask] = image[mask]
            
            clean_path = os.path.join(output_dir, frame_names[out_frame_idx])
            
            # NumPy ile dosya kaydetme (UTF-8 / Karakter seti destekli çözüm)
            cv2.imencode('.jpg', clean_image)[1].tofile(clean_path)
            
            print(f"    -> İşlendi: {frame_names[out_frame_idx]}")
            
        # ---------------------------------------------------------
        # [AŞAMA 7] Bellek (VRAM) Temizliği
        # ---------------------------------------------------------
        predictor.reset_state(inference_state)
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
            
        print(f"--- [BAŞARILI] Segmentasyon süreci tamamlandı. Çıktı dizini: {output_dir} ---")
        return {
            "success": True,
            "message": f"{len(frame_names)} adet görüntü SAM 2.1 modeli ile başarıyla segmente edildi.",
            "output_folder": output_dir
        }

    except Exception as e:
        print(f"[HATA] Segmentasyon işlemi sırasında bir istisna oluştu: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

if __name__ == "__main__":
    import uvicorn
    # Servis başlatma yapılandırması
    uvicorn.run(app, host="0.0.0.0", port=8004)