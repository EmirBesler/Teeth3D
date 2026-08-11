namespace Teeth3DASPBackend.Models
{
    public class SegmentationRequest
    {
        public string TargetFolder { get; set; }

        //React'ten gelen noktaları karşılar
        public string points_json { get; set; }
    }
}
