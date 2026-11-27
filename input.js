/* DOM-independent mappings, shared by browser input and tests. */
(function (root) {
    "use strict";
    var special = {Escape: 0x011b, Backspace: 0x0e08, Tab: 0x0f09, Enter: 0x1c0d,
        ArrowUp: 0x4800, ArrowDown: 0x5000, ArrowLeft: 0x4b00, ArrowRight: 0x4d00,
        Home: 0x4700, End: 0x4f00, PageUp: 0x4900, PageDown: 0x5100,
        Insert: 0x5200, Delete: 0x5300, F11: 0x8500, F12: 0x8600};
    for (var i = 1; i <= 10; i++) special["F" + i] = (0x3a + i) << 8;
    var scans = {}, rows = ["1234567890-=", "qwertyuiop[]", "asdfghjkl;'", "zxcvbnm,./"];
    var starts = [2, 16, 30, 44];
    rows.forEach(function (row, n) { for (var j = 0; j < row.length; j++) scans[row[j]] = starts[n] + j; });
    scans["`"] = 0x29; scans["\\"] = 0x2b; scans[" "] = 0x39;
    var shifted = "!@#$%^&*()_+{}:\"~|<>?", plain = "1234567890-=[];'`\\,./";
    for (i = 0; i < shifted.length; i++) scans[shifted[i]] = scans[plain[i]];
    var api = {
        key: function (key, ctrl) {
            if (special[key]) return special[key];
            if (key.length !== 1 || key.charCodeAt(0) < 32 || key.charCodeAt(0) > 126) return 0;
            var ascii = key.charCodeAt(0), scan = scans[key.toLowerCase()] || 0;
            if (ctrl && /^[a-z]$/i.test(key)) ascii = key.toUpperCase().charCodeAt(0) - 64;
            return (scan << 8) | ascii;
        },
        point: function (x, y, rect) {
            return [Math.max(0, Math.min(639, Math.floor((x - rect.left) * 640 / rect.width))),
                Math.max(0, Math.min(479, Math.floor((y - rect.top) * 480 / rect.height)))];
        },
        mediaError: function (bios, disk) {
            if (!bios || bios.size < 65536 || bios.size > 1048576) return "Select a BIOS ROM between 64 KiB and 1 MiB.";
            if (disk && (disk.size < 512 || disk.size > 32 * 1024 * 1024 || disk.size % 512))
                return "Select a raw disk of whole 512-byte sectors, up to 32 MiB.";
            return "";
        }
    };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.AtlasInput = api;
}(typeof window !== "undefined" ? window : this));
