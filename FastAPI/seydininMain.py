import os
import subprocess
import shutil
import traceback
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

# ==========================================
# SİSTEM VE DİZİN YAPILANDIRMASI
# ==========================================
COLMAP_EXE = r"C:\COLMAP\COLMAP.bat"

# Nihai çıktıların kaydedileceği ana hedef dizin
OUTPUTS_BASE_DIR = r"C:\Users\EmirB\OneDrive\Masaüstü\Bitirme Projesi\Diş Projesine Dair Her şey\Teeth3D\ASP API\Teeth3DASPBackend\Teeth3DASPBackend\Uploads\Outputs"

# COLMAP I/O hatalarını önlemek için kullanılacak geçici çalışma dizini (İşlem bitiminde temizlenir)
TEMP_SAFE_ZONE = r"C:\Teeth3D_Temp"

app = FastAPI(title="Teeth3D Otonom Modelleme Motoru")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class CompleteMeshRequest(BaseModel):
    segmentation_folder: str  

# ==========================================
# UÇTAN UCA REKONSTRÜKSİYON SÜRECİ
# ==========================================
@app.post("/generate-complete-3d")
async def generate_complete_3d(request: CompleteMeshRequest):
    original_images_dir = request.segmentation_folder
    
    if not os.path.exists(original_images_dir):
        raise HTTPException(status_code=404, detail=f"Görüntü dizini bulunamadı: {original_images_dir}")
        
    # Orijinal klasör adı (Parantezli ve boşluklu formattaki dizin ismi)
    folder_name = os.path.basename(original_images_dir.rstrip("\\/"))
    
    # Hedef Dizin: Ana çıktı dizini altındaki projeye özel klasör
    final_workspace_dir = os.path.join(OUTPUTS_BASE_DIR, folder_name)

    # İzole Çalışma Ortamı (ASCII uyumlu, boşluksuz dosya yolları tahsisi)
    safe_workspace = os.path.join(TEMP_SAFE_ZONE, "Aktif_Model")
    safe_images_dir = os.path.join(safe_workspace, "images")
    db_path = os.path.join(safe_workspace, "database.db")
    sparse_dir = os.path.join(safe_workspace, "sparse")
    dense_dir = os.path.join(safe_workspace, "dense")

    print("\n" + "="*60)
    print(f"[BİLGİ] Rekonstrüksiyon süreci başlatıldı. Veriler geçici çalışma dizinine kopyalanıyor...")
    print("="*60)

    # Geçici çalışma alanının hazırlanması
    if os.path.exists(safe_workspace):
        shutil.rmtree(safe_workspace, ignore_errors=True)
    os.makedirs(safe_workspace, exist_ok=True)
    os.makedirs(sparse_dir, exist_ok=True)
    os.makedirs(dense_dir, exist_ok=True)

    # Görüntülerin geçici dizine aktarılması
    shutil.copytree(original_images_dir, safe_images_dir, dirs_exist_ok=True)

    images = [f for f in os.listdir(safe_images_dir) if f.lower().endswith(('.jpg', '.jpeg', '.png'))]
    if len(images) < 3:
        raise HTTPException(status_code=400, detail="COLMAP optimizasyonu için en az 3 geçerli görüntü gereklidir.")

    try:
        # =========================================================
        # BÖLÜM 1: COLMAP NOKTA BULUTU ÜRETİMİ
        # =========================================================
        print("\n--- [AŞAMA 1/5] Özellik Çıkarımı (Feature Extraction) ---")
        subprocess.run([COLMAP_EXE, "feature_extractor", 
                        "--database_path", db_path, 
                        "--image_path", safe_images_dir,
                        "--SiftExtraction.max_image_size", "2000"], check=True)
        
        print("\n--- [AŞAMA 2/5] Özellik Eşleştirme (Exhaustive Matching) ---")
        subprocess.run([COLMAP_EXE, "exhaustive_matcher", 
                        "--database_path", db_path], check=True)
        
        print("\n--- [AŞAMA 3/5] Kamera Hizalama ve SfM (Structure from Motion) ---")
        subprocess.run([COLMAP_EXE, "mapper", 
                        "--database_path", db_path, 
                        "--image_path", safe_images_dir, 
                        "--output_path", sparse_dir], check=True)
        
        actual_sparse_dir = os.path.join(sparse_dir, "0") if os.path.exists(os.path.join(sparse_dir, "0")) else sparse_dir

        print("\n--- [AŞAMA 4/5] Lens Distorsiyonu Düzeltimi (Image Undistortion) ---")
        subprocess.run([COLMAP_EXE, "image_undistorter", 
                        "--image_path", safe_images_dir, 
                        "--input_path", actual_sparse_dir, 
                        "--output_path", dense_dir], check=True)

        print("\n--- [AŞAMA 5/5] Yoğun Derinlik Haritası Çıkarımı (PatchMatch Stereo) ---")
        subprocess.run([COLMAP_EXE, "patch_match_stereo", 
                        "--workspace_path", dense_dir,
                        "--PatchMatchStereo.max_image_size", "2000"], check=True)
        
        noktabulutu_ply = os.path.join(dense_dir, "noktabulutu.ply")
        subprocess.run([COLMAP_EXE, "stereo_fusion", 
                        "--workspace_path", dense_dir,
                        "--workspace_format", "COLMAP",
                        "--input_type", "geometric",
                        "--output_path", noktabulutu_ply], check=True)
        
        print(f"\n[BAŞARILI] Nokta bulutu başarıyla üretildi.")

        # =========================================================
        # BÖLÜM 2: MESH OPTİMİZASYONU (OPEN3D)
        # =========================================================
        print("\n--- [AŞAMA MESH] Open3D Yüzey Rekonstrüksiyonu Başlatılıyor ---")
        
        # Algoritma aynı kök dizinde barındığı için doğrudan çağrılmaktadır
        mesh_script_name = "meshSeydinin.py"
        subprocess.run(["python", mesh_script_name, dense_dir], check=True)
        
        # =========================================================
        # BÖLÜM 3: DOSYA AKTARIMI VE TEMİZLİK
        # =========================================================
        print("\n[BİLGİ] Modelleme tamamlandı. Çıktılar hedef dizine aktarılıyor...")
        
        # Hedef dizindeki eski kalıntıların temizlenmesi
        if os.path.exists(final_workspace_dir):
            shutil.rmtree(final_workspace_dir, ignore_errors=True)
            
        # Geçici dizindeki işlenmiş verilerin nihai dizine kopyalanması
        shutil.copytree(safe_workspace, final_workspace_dir, dirs_exist_ok=True)
        
        # Geçici çalışma dizininin bellekten/diskten temizlenmesi
        shutil.rmtree(TEMP_SAFE_ZONE, ignore_errors=True)

        # İstemciye (API) iletilecek nihai dosya yolu
        final_mesh_path = os.path.join(final_workspace_dir, "dense", "meshlicikti.ply")
        
        print("\n" + "="*60)
        print(f"[BAŞARILI] Tüm süreç tamamlandı.\n[BİLGİ] Çıktı Yolu: {final_mesh_path}")
        print("="*60 + "\n")

        return {
            "success": True, 
            "message": "3D model başarıyla üretildi ve hedef dizine aktarıldı.", 
            "workspace_dir": final_workspace_dir,
            "final_mesh_path": final_mesh_path
        }

    except subprocess.CalledProcessError as e:
        print(f"\n[HATA] Alt süreç yürütülürken hata oluştu: {e}")
        raise HTTPException(status_code=500, detail="Fotogrametri motoru işlemi sırasında sistem hatası oluştu.")
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8002)