import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:file_picker/file_picker.dart';

void main() {
  runApp(const Teeth3DApp());
}

const Color bgColor = Color(0xFF0F1115);
const Color cardColor = Color(0xFF1A1D24);
const Color accentGreen = Color(0xFF2DD4BF);
const Color errorRed = Color(0xFFEF4444);
const Color logBgColor = Color(0xFF111827);

class Teeth3DApp extends StatelessWidget {
  const Teeth3DApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Teeth3D',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        brightness: Brightness.dark,
        scaffoldBackgroundColor: bgColor,
        primaryColor: accentGreen,
        fontFamily: 'Segoe UI',
      ),
      home: const DashboardScreen(),
    );
  }
}

class DashboardScreen extends StatefulWidget {
  const DashboardScreen({super.key});

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  // Karargah Adresi
  final String baseUrl = "https://localhost:7160/api/video";

  PlatformFile? _videoFile;
  int? _loadingStep;
  final List<String> _statusLogs = ["[SİSTEM] hazır,istek bekleniyor..."];

  String _savedVideoName = "";
  String _picturesFolder = "";
  String _segmentedFolder = "";
  String _firstFrameUrl = "";

  final List<Offset> _points = [];

  void _addLog(String message) {
    final time =
        "${DateTime.now().hour.toString().padLeft(2, '0')}:${DateTime.now().minute.toString().padLeft(2, '0')}:${DateTime.now().second.toString().padLeft(2, '0')}";
    setState(() {
      _statusLogs.insert(0, "[$time] $message");
    });
  }

  void _handleImageTap(TapDownDetails details, BoxConstraints constraints) {
    double xPercent = details.localPosition.dx / constraints.maxWidth;
    double yPercent = details.localPosition.dy / constraints.maxHeight;

    setState(() {
      _points.add(Offset(xPercent, yPercent));
    });
    _addLog("Hedef Nokta Eklendi (Toplam: ${_points.length} Nokta)");
  }

  void _clearPoints() {
    setState(() => _points.clear());
    _addLog("[BİLGİ] Tüm hedef noktalar temizlendi.");
  }

  // ==========================================
  // ADIM 1: VİDEO YÜKLEME
  // ==========================================
  Future<void> _handleVideoUpload() async {
    // DİKKAT: .platform kaldırıldı, yeni sürüme uyumlu!
    FilePickerResult? result = await FilePicker.pickFiles(type: FileType.video);

    if (result != null) {
      setState(() {
        _videoFile = result.files.first;
        _loadingStep = 1;
      });
      _addLog("Adım 1: video seçildi, gönderiliyor... (${_videoFile!.name})");

      try {
        var request = http.MultipartRequest(
          'POST',
          Uri.parse('$baseUrl/upload-video'),
        );

        if (_videoFile!.bytes != null) {
          request.files.add(
            http.MultipartFile.fromBytes(
              'file',
              _videoFile!.bytes!,
              filename: _videoFile!.name,
            ),
          );
        } else if (_videoFile!.path != null) {
          request.files.add(
            await http.MultipartFile.fromPath('file', _videoFile!.path!),
          );
        }

        var streamedResponse = await request.send();
        var response = await http.Response.fromStream(streamedResponse);
        var data = jsonDecode(response.body);

        if (data['success'] == true) {
          setState(() {
            _savedVideoName = data['fileName'] ?? _videoFile!.name;
          });
          _addLog("Adım 1 Başarılı: Video kaydedildi.");
        } else {
          _addLog("Adım 1 Başarısız: ${data['message']}");
        }
      } catch (e) {
        _addLog("!!! Adım 1 Hatası: $e");
      } finally {
        setState(() => _loadingStep = null);
      }
    }
  }

  // ==========================================
  // ADIM 2: KARELERE BÖLME
  // ==========================================
  Future<void> _handleExtractFrames() async {
    setState(() {
      _loadingStep = 2;
      _points.clear();
    });
    _addLog("Adım 2: Video 60 kareye bölünüyor...");

    try {
      final response = await http.post(
        Uri.parse('$baseUrl/extract-frames'),
        headers: {"Content-Type": "application/json"},
        body: jsonEncode({"fileName": _savedVideoName}),
      );
      final data = jsonDecode(response.body);

      if (data['success'] == true) {
        String fileNameWithoutExt = _savedVideoName.split('.').first;
        setState(() {
          // ZIRHLI YOL: 'r' kalkanı aktif, boşluklar güvende.
          _picturesFolder =
              r"C:\Users\EmirB\OneDrive\Masaüstü\Bitirme Projesi\Diş Projesine Dair Her şey\Teeth3D\ASP API\Teeth3DASPBackend\Teeth3DASPBackend\Uploads\Pictures\" +
              fileNameWithoutExt;
          _firstFrameUrl =
              "${baseUrl.replaceAll('/api/video', '')}/Uploads/Pictures/$fileNameWithoutExt/00000.jpg";
        });
        _addLog(" Adım 2 Başarılı: Kareler çıkarıldı. İşaretleme alanı aktif!");
      } else {
        _addLog(" Adım 2 Başarısız: ${data['message']}");
      }
    } catch (e) {
      _addLog("!!! Adım 2 Hatası: $e");
    } finally {
      setState(() => _loadingStep = null);
    }
  }

  // ==========================================
  // ADIM 3: SAM 2.1 MASKLEME
  // ==========================================
  Future<void> _handleSegmentation() async {
    setState(() => _loadingStep = 3);
    _addLog("Adım 3: SAM 2.1'e  ${_points.length} nokta gönderiliyor...");

    // Noktaları backendin beklediği [x, y] formatına çevir (1080x1920 dikey video varsayımı)
    List<List<int>> apiPoints = _points
        .map((p) => [(p.dx * 1080).round(), (p.dy * 1920).round()])
        .toList();

    try {
      final response = await http.post(
        Uri.parse('$baseUrl/segment-frames'),
        headers: {"Content-Type": "application/json"},
        body: jsonEncode({
          "TargetFolder": _picturesFolder,
          "points_json": jsonEncode(apiPoints),
        }),
      );
      final data = jsonDecode(response.body);

      if (data['success'] == true) {
        String fileNameWithoutExt = _savedVideoName.split('.').first;
        setState(() {
          // ZIRHLI YOL: Segmentasyon klasörü için.
          _segmentedFolder =
              r"C:\Users\EmirB\OneDrive\Masaüstü\Bitirme Projesi\Diş Projesine Dair Her şey\Teeth3D\ASP API\Teeth3DASPBackend\Teeth3DASPBackend\Uploads\SegmentationPictures\" +
              fileNameWithoutExt;
        });
        _addLog("Adım 3 Başarılı: Dinamik maskeleme bitti.");
      } else {
        _addLog("Adım 3 Başarısız: ${data['message']}");
      }
    } catch (e) {
      _addLog("!!! Adım 3 Hatası: $e");
    } finally {
      setState(() => _loadingStep = null);
    }
  }

  // ==========================================
  // ADIM 4: COLMAP & MESH ÜRETİMİ
  // ==========================================
  Future<void> _handleGenerateMesh() async {
    setState(() => _loadingStep = 4);
    _addLog("ADIM 4: OTONOM MODELLEME BAŞLADI! COLMAP ve Open3D devrede...");

    try {
      final response = await http.post(
        Uri.parse('$baseUrl/generate-mesh'),
        headers: {"Content-Type": "application/json"},
        body: jsonEncode({"SegmentationFolder": _segmentedFolder}),
      );
      final data = jsonDecode(response.body);

      if (data['success'] == true) {
        _addLog(" BÜYÜK ZAFER! 3D Diş Modeli otonom olarak üretildi.");
      } else {
        _addLog("Adım 4 Başarısız: ${data['message']}");
      }
    } catch (e) {
      _addLog("!!! Adım 4 Hatası: $e");
    } finally {
      setState(() => _loadingStep = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Padding(
        padding: const EdgeInsets.all(24.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // BAŞLIK
            Row(
              children: [
                const Icon(
                  Icons.hexagon_outlined,
                  color: accentGreen,
                  size: 32,
                ),
                const SizedBox(width: 10),
                const Text(
                  "Teeth3D Studio",
                  style: TextStyle(
                    fontSize: 24,
                    fontWeight: FontWeight.bold,
                    color: Colors.white,
                  ),
                ),
                const Spacer(),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 16,
                    vertical: 8,
                  ),
                  decoration: BoxDecoration(
                    color: accentGreen.withOpacity(0.1),
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(color: accentGreen.withOpacity(0.5)),
                  ),
                  child: const Row(
                    children: [
                      Icon(Icons.show_chart, color: accentGreen, size: 16),
                      SizedBox(width: 8),
                      Text(
                        "System Ready",
                        style: TextStyle(
                          color: accentGreen,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            const Text(
              "Hybrid 3D Dental Reconstruction Engine",
              style: TextStyle(color: Colors.grey),
            ),
            const SizedBox(height: 30),

            // GÖVDE
            Expanded(
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // SOL PANEL: KONTROLLER
                  Expanded(
                    flex: 1,
                    child: Column(
                      children: [
                        _buildControlCard(),
                        const SizedBox(height: 20),
                        _buildLogCard(),
                      ],
                    ),
                  ),
                  const SizedBox(width: 24),

                  // SAĞ PANEL: İŞARETLEME ALANI
                  Expanded(flex: 1, child: _buildImageTargetCard()),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildControlCard() {
    return Container(
      padding: const EdgeInsets.all(24),
      decoration: BoxDecoration(
        color: cardColor,
        borderRadius: BorderRadius.circular(16),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text(
            "Reconstruction Engine",
            style: TextStyle(
              fontSize: 18,
              fontWeight: FontWeight.w600,
              color: Colors.white,
            ),
          ),
          const SizedBox(height: 4),
          const Text(
            "Select and configure your 3D mesh engine",
            style: TextStyle(color: Colors.grey, fontSize: 12),
          ),
          const SizedBox(height: 24),

          _buildStepButton(
            title: _videoFile == null
                ? "1. Select Video"
                : "1. Video Selected: ${_videoFile!.name}",
            isActive: _loadingStep == null,
            isLoading: _loadingStep == 1,
            onPressed: _handleVideoUpload,
          ),
          const SizedBox(height: 16),
          _buildStepButton(
            title: "2. Extract Frames (60x)",
            isActive: _loadingStep == null && _savedVideoName.isNotEmpty,
            isLoading: _loadingStep == 2,
            onPressed: _handleExtractFrames,
          ),
          const SizedBox(height: 16),
          Row(
            children: [
              Expanded(
                child: _buildStepButton(
                  title: "3. SAM 2.1 Segmentation",
                  isActive:
                      _loadingStep == null &&
                      _picturesFolder.isNotEmpty &&
                      _points.isNotEmpty,
                  isLoading: _loadingStep == 3,
                  onPressed: _handleSegmentation,
                ),
              ),
              const SizedBox(width: 12),
              Text(
                _points.isNotEmpty
                    ? "📍 ${_points.length} Points"
                    : " Awaiting points",
                style: TextStyle(
                  color: _points.isNotEmpty ? accentGreen : errorRed,
                  fontSize: 12,
                  fontWeight: FontWeight.bold,
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          _buildStepButton(
            title: "Start COLMAP Processing",
            isActive: _loadingStep == null && _segmentedFolder.isNotEmpty,
            isLoading: _loadingStep == 4,
            onPressed: _handleGenerateMesh,
            isPrimary: true,
          ),
        ],
      ),
    );
  }

  Widget _buildStepButton({
    required String title,
    required bool isActive,
    required bool isLoading,
    required VoidCallback onPressed,
    bool isPrimary = false,
  }) {
    return SizedBox(
      width: double.infinity,
      height: 50,
      child: ElevatedButton(
        style: ElevatedButton.styleFrom(
          backgroundColor: isPrimary ? accentGreen : Colors.transparent,
          foregroundColor: isPrimary ? Colors.black : Colors.white,
          side: isPrimary
              ? BorderSide.none
              : BorderSide(color: accentGreen.withOpacity(0.5)),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
          elevation: 0,
        ),
        onPressed: isActive ? onPressed : null,
        child: isLoading
            ? const SizedBox(
                height: 20,
                width: 20,
                child: CircularProgressIndicator(
                  strokeWidth: 2,
                  color: Colors.white,
                ),
              )
            : Text(
                title,
                style: const TextStyle(
                  fontWeight: FontWeight.bold,
                  fontSize: 14,
                ),
              ),
      ),
    );
  }

  Widget _buildLogCard() {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.all(20),
        decoration: BoxDecoration(
          color: logBgColor,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: Colors.white10),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              "System Progress",
              style: TextStyle(
                fontSize: 16,
                fontWeight: FontWeight.bold,
                color: Colors.white,
              ),
            ),
            const SizedBox(height: 12),
            Expanded(
              child: ListView.builder(
                itemCount: _statusLogs.length,
                itemBuilder: (context, index) {
                  final log = _statusLogs[index];
                  Color logColor = Colors.grey[400]!;
                  if (log.contains("") || log.contains("BÜYÜK ZAFER"))
                    logColor = accentGreen;
                  if (log.contains("") || log.contains("!!!"))
                    logColor = errorRed;

                  return Padding(
                    padding: const EdgeInsets.only(bottom: 8.0),
                    child: Text(
                      log,
                      style: TextStyle(
                        color: logColor,
                        fontFamily: 'monospace',
                        fontSize: 12,
                      ),
                    ),
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildImageTargetCard() {
    return Container(
      padding: const EdgeInsets.all(24),
      decoration: BoxDecoration(
        color: cardColor,
        borderRadius: BorderRadius.circular(16),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text(
                "Target Point Assignment",
                style: TextStyle(
                  fontSize: 18,
                  fontWeight: FontWeight.w600,
                  color: Colors.white,
                ),
              ),
              TextButton(
                onPressed: _clearPoints,
                child: const Text(
                  "Clear Points",
                  style: TextStyle(color: Colors.grey),
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          Expanded(
            child: _picturesFolder.isEmpty
                ? Center(
                    child: Text(
                      "Waiting for frame extraction...",
                      style: TextStyle(color: Colors.grey.withOpacity(0.5)),
                    ),
                  )
                : LayoutBuilder(
                    builder: (context, constraints) {
                      return GestureDetector(
                        onTapDown: (details) =>
                            _handleImageTap(details, constraints),
                        child: Container(
                          decoration: BoxDecoration(
                            border: Border.all(
                              color: accentGreen.withOpacity(0.5),
                              width: 2,
                            ),
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Stack(
                            fit: StackFit.expand,
                            children: [
                              Image.network(
                                _firstFrameUrl,
                                fit: BoxFit.contain,
                                errorBuilder: (context, error, stackTrace) =>
                                    const Center(
                                      child: Icon(
                                        Icons.broken_image,
                                        color: Colors.grey,
                                        size: 50,
                                      ),
                                    ),
                              ),
                              ..._points.map((point) {
                                return Positioned(
                                  left: point.dx * constraints.maxWidth - 6,
                                  top: point.dy * constraints.maxHeight - 6,
                                  child: Container(
                                    width: 12,
                                    height: 12,
                                    decoration: BoxDecoration(
                                      color: errorRed,
                                      shape: BoxShape.circle,
                                      border: Border.all(
                                        color: Colors.white,
                                        width: 2,
                                      ),
                                      boxShadow: [
                                        BoxShadow(
                                          color: errorRed.withOpacity(0.8),
                                          blurRadius: 8,
                                        ),
                                      ],
                                    ),
                                  ),
                                );
                              }),
                            ],
                          ),
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }
}
