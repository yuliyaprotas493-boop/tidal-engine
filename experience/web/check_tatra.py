"""Guard shipped Tatra DEM orientation with independent lake and summit checks."""
from pathlib import Path
from PIL import Image

def validate(img):
    # North-up pixel centres: west 18.8°, east 21.2°, south 48.4°, north 50.2°.
    assert img.size == (1536, 1536) and img.mode == "L", (img.mode, img.size)
    def sample(lat, lon):
        x = int((lon - 18.8) / 2.4 * img.width)
        y = int((50.2 - lat) / 1.8 * img.height)
        return img.getpixel((x, y)) * 11
    # Published lake levels, ±2 source codes to allow resampling and water level.
    # The nearest coarse pixel at Rysy is not a survey of the summit itself.
    for name, lat, lon, ref, tolerance in [
        ("Morskie Oko", 49.197, 20.070, 1395, 22),
        ("Wielki Staw Polski", 49.207, 20.039, 1665, 22),
        ("Rysy massif", 49.1795, 20.088, 2499, 170),
    ]:
        actual = sample(lat, lon)
        if abs(actual - ref) > tolerance:
            raise ValueError(f"{name}: {actual} m, expected {ref} ± {tolerance} m; check DEM axes")
        print(f"{name}: {actual} m (geographic check, not a tracked bird altitude)")

if __name__ == "__main__":
    import sys
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).with_name("tatra.png")
    with Image.open(path) as image:
        validate(image)

