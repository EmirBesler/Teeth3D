using Microsoft.AspNetCore.Mvc;
using System.Text;
using System.Text.Json;
using Teeth3DASPBackend.Models;

[ApiController]
[Route("api/video")]
public class VideoController : ControllerBase
{
    private readonly string _uploadFolder = Path.Combine(Directory.GetCurrentDirectory(), "Uploads");

    // İstemciden gelen video dosyasını doğrular ve sunucuya asenkron olarak kaydeder.
    [HttpPost("upload-video")]
    [DisableRequestSizeLimit]
    public async Task<IActionResult> UploadVideo(IFormFile file)
    {
        // 1. Veri Doğrulama (Validation): Dosya bütünlüğü kontrolü
        if (file == null || file.Length == 0)
        {
            return BadRequest(new { success = false, message = "Geçersiz istek: Video dosyası seçilmedi veya dosya içeriği boş." });
        }

        // 2. Format Doğrulaması: Yalnızca desteklenen video uzantılarına izin verilir
        var allowedExtensions = new[] { ".mp4", ".mov", ".avi", ".mkv" };
        var extension = Path.GetExtension(file.FileName).ToLower();

        if (!allowedExtensions.Contains(extension))
        {
            return BadRequest(new
            {
                success = false,
                message = $"Desteklenmeyen dosya formatı ({extension}). Lütfen MP4, MOV, AVI veya MKV formatlarında yükleme yapınız."
            });
        }

        // 3. Boyut Doğrulaması (Size Limit): Sunucu bellek yönetimi için üst sınır (Örn: 500 MB)
        long maxFileSize = 500 * 1024 * 1024; // 500 Megabayt
        if (file.Length > maxFileSize)
        {
            return BadRequest(new { success = false, message = "Dosya boyutu sınır aşımı: Yüklenecek video 500 MB limitini aşamaz." });
        }

        try
        {
            // 4. Dizin Yapılandırması: Uploads/Videos kök dizininin kontrolü ve oluşturulması
            var videosFolder = Path.Combine(_uploadFolder, "Videos");
            if (!Directory.Exists(videosFolder))
            {
                Directory.CreateDirectory(videosFolder);
            }

            // 5. Güvenli Dosya İsimlendirme (Sanitization): 
            // Çakışmaları önlemek adına zaman damgası eklenir ve geçersiz karakterler temizlenir.
            var originalFileName = Path.GetFileNameWithoutExtension(file.FileName);
            var safeFileName = string.Join("_", originalFileName.Split(Path.GetInvalidFileNameChars()));
            var uniqueFileName = $"{DateTime.Now:yyyyMMdd_HHmmss}_{safeFileName}{extension}";

            var filePath = Path.Combine(videosFolder, uniqueFileName);

            // 6. Asenkron Akış (FileStream): Sunucu RAM tüketimini optimize ederek veriyi diske yazma işlemi
            using (var stream = new FileStream(filePath, FileMode.Create, FileAccess.Write, FileShare.None, bufferSize: 4096, useAsync: true))
            {
                await file.CopyToAsync(stream);
            }

            // 7. Başarılı Yanıt (Success Response): İstemciye (React/Flutter) sonraki adımlar için dosya referansı dönülür
            return Ok(new
            {
                success = true,
                message = "Video dosyası sunucuya başarıyla yüklendi.",
                fileName = uniqueFileName,
                savedPath = filePath
            });
        }
        catch (System.Exception ex)
        {
            // Dahili Sunucu Hatası (Internal Server Error)
            return StatusCode(500, new
            {
                success = false,
                message = $"Dosya kayıt işlemi sırasında dahili sunucu hatası oluştu: {ex.Message}"
            });
        }
    }

    // Video dosyasından kare (frame) çıkarımı yapması için görüntü işleme mikroservisini tetikler.
    [HttpPost("extract-frames")]
    public async Task<IActionResult> ExtractFrames([FromBody] ExtractionRequest request)
    {
        // 1. İstek Parametrelerinin Doğrulanması
        if (string.IsNullOrEmpty(request.FileName))
        {
            return BadRequest(new { success = false, message = "Geçersiz istek: Dosya adı belirtilmedi." });
        }

        var filePath = Path.Combine(_uploadFolder, "Videos", request.FileName);

        // 2. Dosya Sistemi Kontrolü: İşlenecek dosyanın varlığı doğrulanır
        if (!System.IO.File.Exists(filePath))
        {
            return NotFound(new { success = false, message = "Belirtilen video dosyası sunucuda bulunamadı." });
        }

        try
        {
            // 3. Mikroservis Veri Yükü (Payload) Hazırlığı
            var payload = new { video_path = filePath };
            var jsonContent = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");

            // 4. HTTP POST İsteği (Görüntü İşleme Servisine Yönlendirme)
            using (var client = new HttpClient())
            {
                var pythonApiUrl = "http://localhost:8003/extract";
                var response = await client.PostAsync(pythonApiUrl, jsonContent);

                if (response.IsSuccessStatusCode)
                {
                    return Ok(new
                    {
                        success = true,
                        message = "Video ayrıştırma işlemi başarıyla tamamlandı ve kareler (frames) oluşturuldu."
                    });
                }
                else
                {
                    // Görüntü İşleme Servisi Hatası
                    var errorMsg = await response.Content.ReadAsStringAsync();
                    return StatusCode((int)response.StatusCode, new
                    {
                        success = false,
                        message = $"Görüntü işleme servisi (Port 8003) hata döndürdü: {errorMsg}"
                    });
                }
            }
        }
        catch (System.Exception ex)
        {
            // Mikroservis İletişim Hatası
            return StatusCode(500, new
            {
                success = false,
                message = $"Görüntü işleme servisi ile iletişim kurulamadı: {ex.Message}"
            });
        }
    }

    // İşlenmiş görüntü kareleri üzerinde SAM 2.1 algoritmasını çalıştırmak üzere yapay zeka servisini tetikler.
    [HttpPost("segment-frames")]
    public async Task<IActionResult> SegmentFrames([FromBody] SegmentationRequest request)
    {
        // 1. Parametre Doğrulaması
        if (string.IsNullOrEmpty(request.TargetFolder))
        {
            return BadRequest(new { success = false, message = "Geçersiz istek: Hedef dizin belirtilmedi." });
        }

        // 2. Dizin Varlığı Kontrolü
        if (!System.IO.Directory.Exists(request.TargetFolder))
        {
            return NotFound(new { success = false, message = "Belirtilen hedef dizin sunucuda bulunamadı." });
        }

        try
        {
            // 3. Veri Yükü (Payload) Hazırlığı
            var payload = new
            {
                folder_path = request.TargetFolder,
                points_json = request.points_json
            };
            var jsonContent = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");

            // 4. AI Servisi (SAM 2.1) Tetiklemesi
            using (var client = new HttpClient())
            {
                var pythonApiUrl = "http://localhost:8004/segment-video";

                // AI çıkarım (inference) işlemleri uzun sürebileceğinden zaman aşımı süresi uzatılır
                client.Timeout = TimeSpan.FromMinutes(10);

                var response = await client.PostAsync(pythonApiUrl, jsonContent);

                if (response.IsSuccessStatusCode)
                {
                    return Ok(new
                    {
                        success = true,
                        message = "Görüntü segmentasyonu tamamlandı. Hedef yapılar başarıyla maskelendi."
                    });
                }
                else
                {
                    var errorMsg = await response.Content.ReadAsStringAsync();
                    return StatusCode((int)response.StatusCode, new
                    {
                        success = false,
                        message = $"Yapay zeka (SAM 2.1) servisi hata döndürdü: {errorMsg}"
                    });
                }
            }
        }
        catch (TaskCanceledException)
        {
            // Zaman Aşımı (Timeout) Yönetimi
            return StatusCode(504, new
            {
                success = false,
                message = "Zaman aşımı (Timeout): Segmentasyon işlemi belirlenen süreyi aştı."
            });
        }
        catch (System.Exception ex)
        {
            return StatusCode(500, new
            {
                success = false,
                message = $"Yapay zeka servisi ile iletişim kurulamadı: {ex.Message}"
            });
        }
    }

    // Segmente edilmiş görüntülerden 3D nokta bulutu ve yüzey ağı (mesh) üretimini başlatır.
    [HttpPost("generate-mesh")]
    public async Task<IActionResult> GenerateComplete3D([FromBody] MeshGenerationRequest request)
    {
        // 1. Parametre Doğrulaması
        if (string.IsNullOrEmpty(request.SegmentationFolder))
        {
            return BadRequest(new { success = false, message = "Geçersiz istek: Kaynak segmentasyon dizini belirtilmedi." });
        }

        // 2. Kaynak Dizin Doğrulaması
        if (!System.IO.Directory.Exists(request.SegmentationFolder))
        {
            return NotFound(new { success = false, message = "Belirtilen segmentasyon dizini sunucuda bulunamadı." });
        }

        try
        {
            using (var client = new HttpClient())
            {
                // COLMAP ve Open3D fotogrametri ardışık düzeni (pipeline) yoğun hesaplama gerektirdiğinden,
                // zaman aşımı süresi (Timeout) 1 saat olarak yapılandırılmıştır.
                client.Timeout = TimeSpan.FromHours(1);

                var pythonApiUrl = "http://localhost:8002/generate-complete-3d";
                var payload = new { segmentation_folder = request.SegmentationFolder };
                var jsonContent = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");

                // Modelleme Servisinin Tetiklenmesi
                var response = await client.PostAsync(pythonApiUrl, jsonContent);

                if (response.IsSuccessStatusCode)
                {
                    // İşlem başarılı, dönen model referansları çözümlenir (Deserialize)
                    var resultString = await response.Content.ReadAsStringAsync();
                    var result = JsonSerializer.Deserialize<JsonElement>(resultString);

                    return Ok(new
                    {
                        success = true,
                        message = "3D rekonstrüksiyon işlemi başarıyla tamamlandı ve mesh üretildi.",
                        workspace = result.GetProperty("workspace_dir").GetString(),
                        final_mesh = result.GetProperty("final_mesh_path").GetString()
                    });
                }
                else
                {
                    var errorMsg = await response.Content.ReadAsStringAsync();
                    return StatusCode((int)response.StatusCode, new { success = false, message = $"Fotogrametri motoru hata döndürdü: {errorMsg}" });
                }
            }
        }
        catch (TaskCanceledException)
        {
            return StatusCode(504, new
            {
                success = false,
                message = "Zaman aşımı (Timeout): 3D modelleme işlemi belirlenen azami süreyi aştı."
            });
        }
        catch (System.Exception ex)
        {
            return StatusCode(500, new
            {
                success = false,
                message = $"Modelleme servisi ile iletişim kurulamadı: {ex.Message}"
            });
        }
    }
}