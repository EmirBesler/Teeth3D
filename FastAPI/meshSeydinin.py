import open3d as o3d
import numpy as np
import os
import sys

# ==========================================
# 1. DOSYA YOLLARI (Dinamik Argüman Alımı)
# ==========================================
# Ana süreçten (main.py) gelen argümanı oku
if len(sys.argv) < 2:
    print("[HATA] 'dense' çalışma dizini parametre olarak sağlanmadı.")
    sys.exit(1)

DENSE_DIR = sys.argv[1]
INPUT_PLY = os.path.join(DENSE_DIR, "noktabulutu.ply")
OUTPUT_MESH = os.path.join(DENSE_DIR, "meshlicikti.ply")

def create_dental_mesh():
    if not os.path.exists(INPUT_PLY):
        print(f"[HATA] Hedef nokta bulutu bulunamadı. Yol: {INPUT_PLY}")
        return

    print("[BİLGİ] Adım 1: Nokta bulutu belleğe yükleniyor...")
    pcd = o3d.io.read_point_cloud(INPUT_PLY)
    print(f"[BİLGİ] Başlangıç Nokta Sayısı: {len(pcd.points)}")

    # 1.5 UZAYSAL HOMOJENİZASYON (Voxel Downsampling)
    bbox = pcd.get_axis_aligned_bounding_box()
    model_size = np.linalg.norm(bbox.get_max_bound() - bbox.get_min_bound())
    voxel_size = model_size / 1000.0 

    pcd_down = pcd.voxel_down_sample(voxel_size=voxel_size)

    # 2. İSTATİSTİKSEL GÜRÜLTÜ FİLTRELEME (Statistical Outlier Removal)
    cl, ind = pcd_down.remove_statistical_outlier(nb_neighbors=40, std_ratio=2.0)
    pcd_clean = pcd_down.select_by_index(ind)

    # 3. YÜZEY NORMALLERİNİN KESTİRİMİ (Normal Estimation)
    search_radius = model_size / 50.0 
    pcd_clean.estimate_normals(search_param=o3d.geometry.KDTreeSearchParamHybrid(radius=search_radius, max_nn=50))
    pcd_clean.orient_normals_consistent_tangent_plane(100)

    # 4. YÜZEY REKONSTRÜKSİYONU (Poisson Surface Reconstruction)
    print("[BİLGİ] Adım 4: Yüksek çözünürlüklü yüzey ağı (mesh) oluşturuluyor (Poisson)...")
    with o3d.utility.VerbosityContextManager(o3d.utility.VerbosityLevel.Error) as cm:
        mesh, densities = o3d.geometry.TriangleMesh.create_from_point_cloud_poisson(
            pcd_clean, depth=11, linear_fit=True
        )

    # 4.5 RENK TRANSFERİ (KD-Tree ile Uzaysal Arama)
    if pcd.has_colors():
        pcd_tree = o3d.geometry.KDTreeFlann(pcd)
        mesh_colors = []
        for v in np.asarray(mesh.vertices):
            [_, idx, _] = pcd_tree.search_knn_vector_3d(v, 1)
            mesh_colors.append(np.asarray(pcd.colors)[idx[0], :])
        mesh.vertex_colors = o3d.utility.Vector3dVector(np.vstack(mesh_colors))

    # 5. HACİM KORUYAN YÜZEY YUMUŞATMA (Taubin Smoothing)
    mesh_smoothed = mesh.filter_smooth_taubin(number_of_iterations=30)
    mesh_smoothed.compute_vertex_normals()

    # 6. ÇIKTI ALMA VE KAYDETME
    o3d.io.write_triangle_mesh(OUTPUT_MESH, mesh_smoothed)
    print(f"[BAŞARILI] Optimize edilmiş rekonstrüksiyon dosyası kaydedildi: {OUTPUT_MESH}")

if __name__ == "__main__":
    create_dental_mesh()