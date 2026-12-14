
import { useRouter, useFocusEffect, useLocalSearchParams } from "expo-router";
import React, { useCallback, useState } from "react";
import {
  Alert,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import { CameraView } from "expo-camera";
import * as FileSystem from "expo-file-system/legacy";
import { api } from "../../services/api";
import { useAuth } from "../../services/auth";
import {
  xinQuyenThongBao,
  datLichNhacThuoc,
  huyLichTheoTenVaGio,
} from "../../services/notifications";
import {
  layThoiGianUong,
  THOI_GIAN_MAC_DINH,
  ThoiGianUong,
} from "../../services/thoiGianUong";
import { docVanBan } from "../../services/speech";

type Medicine = {
  id: string;
  tenThuoc: string;
  mauSac: string;
  gioUong: string[];
  lieuDung: string; // Liều OCR nhận diện, dùng làm giá trị gợi ý
  soLuong: string;
  tongSoVien: string;
  donViTong: string;
  nhomTonKhoId: string;
  ngayBatDau: string;
  thuTrongTuan: number[];
  truocSauAn: "TRUOC" | "SAU" | "KHONG";
  lieuDungTheoGio: Record<string, string>;
  lanMoiNgay: string;
  ghiChu: string;
  congDung: string;
  nhomThuoc: string;
  tacDungPhu: string;
  chongChiDinh: string;
  luuY: string;
};

type GoiYGio = {
  label: string;
  time: string;
  icon: string;
  color: string;
  bg: string;
};

const CAC_NGAY = [
  { value: 1, label: "T2" },
  { value: 2, label: "T3" },
  { value: 3, label: "T4" },
  { value: 4, label: "T5" },
  { value: 5, label: "T6" },
  { value: 6, label: "T7" },
  { value: 0, label: "CN" },
];

function ngayHienTai() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function laySoLuongMoiLan(lieuDung: string) {
  const text = lieuDung.trim();
  const fractionMatch = text.match(/(?:^|[^\d])(\d+)\s*\/\s*(\d+)\s*(?:viên|gói|chai|ống|ml|lọ|tuýp|túi|vỉ|hộp)?\b/i);
  if (fractionMatch) {
    const numerator = Number(fractionMatch[1]);
    const denominator = Number(fractionMatch[2]);
    if (denominator > 0) {
      return String(Math.max(1, Math.ceil(numerator / denominator)));
    }
  }

  const match = text.match(/(?:^|[^\d/])(\d+(?:[.,]\d+)?)\s*(?:viên|gói|chai|ống|ml|lọ|tuýp|túi|vỉ|hộp)?\b/i);
  if (!match) return "1";
  return String(Math.max(1, Math.ceil(Number(match[1].replace(",", ".")))));
}

function layDonViTong(lieuDung: string) {
  const match = String(lieuDung || "").match(
    /\b(viên|gói|chai|ống|ml|lọ|tuýp|túi|vỉ|hộp)\b/i
  );
  return match ? match[1].toLowerCase() : "viên";
}

function layDonViHienThi(medicine: Medicine) {
  const donViOCR = String(medicine.donViTong || "").trim().toLowerCase();
  if (donViOCR && /\b(viên|gói|chai|ống|ml|lọ|tuýp|túi|vỉ|hộp)\b/i.test(donViOCR)) {
    return layDonViTong(donViOCR);
  }
  return layDonViTong(medicine.lieuDung);
}

function goiYGio(
  thoiGian: any,
  gioMacDinh: ThoiGianUong
): string[] {
  const danhSachThoiGian = Array.isArray(thoiGian)
    ? thoiGian
    : [thoiGian];

  const text = danhSachThoiGian
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  const gioDuocNhac: string[] = [];

  if (text.includes("sáng") || text.includes("morning")) {
    gioDuocNhac.push(gioMacDinh.sang);
  }

  if (text.includes("trưa") || text.includes("noon")) {
    gioDuocNhac.push(gioMacDinh.trua);
  }

  if (text.includes("chiều") || text.includes("afternoon")) {
    gioDuocNhac.push(gioMacDinh.chieu);
  }

  if (
    text.includes("tối") ||
    text.includes("evening") ||
    text.includes("đêm")
  ) {
    gioDuocNhac.push(gioMacDinh.toi);
  }

  return [...new Set(gioDuocNhac)];
}

export default function ThemThuoc() {
  const { benhNhanDangChon, vaiTro } = useAuth();
  const thongTinId = benhNhanDangChon?.THONGTIN_ID;
  const laBenhNhan = vaiTro === "BENH_NHAN";
  const params = useLocalSearchParams<{ thuocId?: string }>();
  const thuocDangSuaId = String(params.thuocId || "");

  const [danhSachThuoc, setDanhSachThuoc] = useState<Medicine[]>([]);
  const [dangLuu, setDangLuu] = useState(false);
  const [dangQuet, setDangQuet] = useState(false);
  const [anhXemTruoc, setAnhXemTruoc] = useState<string | null>(null);
  const [mimeXemTruoc, setMimeXemTruoc] = useState("image/jpeg");
  const [chiTietMoRong, setChiTietMoRong] = useState<string[]>([]);

  const [thoiGianUong, setThoiGianUong] =
    useState<ThoiGianUong>(THOI_GIAN_MAC_DINH);

  const router = useRouter();

  useFocusEffect(
    useCallback(() => {
      if (!thuocDangSuaId) return;
      let active = true;
      const loadMedication = async () => {
        try {
          const response = await api(`/thuoc/${thuocDangSuaId}`);
          const item = response.data;
          if (!active || !item) return;
          const days = typeof item.THU_TRONG_TUAN === "string"
            ? JSON.parse(item.THU_TRONG_TUAN)
            : item.THU_TRONG_TUAN;
          setDanhSachThuoc([{
            id: thuocDangSuaId,
            tenThuoc: item.TENTHUOC || "",
            mauSac: item.MAUTHUOC || "",
            gioUong: [String(item.GIOUONG || "").slice(0, 5)],
            lieuDung: item.LIEUDUNG || "",
            soLuong: String(item.SOLUONG ?? 1),
            tongSoVien: item.TONG_SO_VIEN == null ? "" : String(item.TONG_SO_VIEN),
            donViTong: layDonViTong(String(item.LIEUDUNG || "")),
            nhomTonKhoId: item.NHOM_TON_KHO_ID || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            ngayBatDau: String(item.NGAY_BAT_DAU || ngayHienTai()).slice(0, 10),
            thuTrongTuan: Array.isArray(days) ? days.map(Number) : [0, 1, 2, 3, 4, 5, 6],
            truocSauAn: item.TRUOC_SAU_AN || "KHONG",
            lieuDungTheoGio: {},
            lanMoiNgay: String(item.LANMOINGAY || ""),
            ghiChu: item.GHI_CHU || "",
            congDung: item.CONGDUNG || "",
            nhomThuoc: item.NHOM_THUOC || "",
            chongChiDinh: item.CHONG_CHI_DINH || "",
            tacDungPhu: item.TAC_DUNG_PHU || "",
            luuY: item.LUU_Y || "",
          }]);
        } catch {
          Alert.alert("Không tải được thuốc", "Vui lòng kiểm tra kết nối và thử mở lại thông tin thuốc.");
        }
      };
      void loadMedication();
      return () => {
        active = false;
      };
    }, [thuocDangSuaId])
  );

  // TẢI THIẾT LẬP GIỜ MỖI KHI MỞ MÀN HÌNH
  useFocusEffect(
    useCallback(() => {
      let dangHoatDong = true;

      const taiThoiGian = async () => {
        try {
          const data = await layThoiGianUong();

          if (dangHoatDong) {
            setThoiGianUong(data);
          }
        } catch (error) {
          console.log("Lỗi tải giờ uống:", error);
        }
      };

      taiThoiGian();

      return () => {
        dangHoatDong = false;
      };
    }, [])
  );

  // DANH SÁCH GIỜ GỢI Ý
  const CAC_GIO_GOI_Y: GoiYGio[] = [
    {
      label: "Buổi sáng",
      time: thoiGianUong.sang,
      icon: "☀️",
      color: "#D99A20",
      bg: "#FFF8E8",
    },
    {
      label: "Buổi trưa",
      time: thoiGianUong.trua,
      icon: "🌤️",
      color: "#E28B3D",
      bg: "#FFF1E6",
    },
    {
      label: "Buổi chiều",
      time: thoiGianUong.chieu,
      icon: "🌇",
      color: "#D97853",
      bg: "#FFF0EA",
    },
    {
      label: "Buổi tối",
      time: thoiGianUong.toi,
      icon: "🌙",
      color: "#7274C9",
      bg: "#F0F0FF",
    },
  ];

  // TẠO THUỐC MỚI
  const taoThuocMoi = (): Medicine => ({
    id: `${Date.now()}-${Math.random()}`,
    tenThuoc: "",
    mauSac: "",
    gioUong: [],
    lieuDung: "",
    soLuong: "1",
    tongSoVien: "",
    donViTong: "",
    nhomTonKhoId: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    ngayBatDau: ngayHienTai(),
    thuTrongTuan: [0, 1, 2, 3, 4, 5, 6],
    truocSauAn: "KHONG",
    lieuDungTheoGio: {},
    lanMoiNgay: "",
    ghiChu: "",
    congDung: "",
    nhomThuoc: "",
    tacDungPhu: "",
    chongChiDinh: "",
    luuY: "",
  });

  // THÊM THUỐC
  const themThuocMoi = () => {
    setDanhSachThuoc((prev) => [...prev, taoThuocMoi()]);
  };

  // XÓA THUỐC
  const xoaThuoc = (id: string) => {
    setDanhSachThuoc((prev) =>
      prev.filter((item) => item.id !== id)
    );
  };

  // CẬP NHẬT THÔNG TIN THUỐC
  const capNhatThuoc = (
    id: string,
    field: keyof Medicine,
    value: any
  ) => {
    setDanhSachThuoc((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, [field]: value } : item
      )
    );
  };

  // CHỌN HOẶC BỎ CHỌN GIỜ
  const toggleGioUong = (id: string, time: string) => {
    setDanhSachThuoc((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;

        const gioMoi = thuocDangSuaId
          ? [time]
          : item.gioUong.includes(time)
          ? item.gioUong.filter((gio) => gio !== time)
          : [...item.gioUong, time].sort();

        return { ...item, gioUong: gioMoi };
      })
    );
  };

  const toggleNgayUong = (id: string, day: number) => {
    setDanhSachThuoc((previous) =>
      previous.map((item) => {
        if (item.id !== id) return item;
        const thuTrongTuan = item.thuTrongTuan.includes(day)
          ? item.thuTrongTuan.filter((value) => value !== day)
          : [...item.thuTrongTuan, day];
        return { ...item, thuTrongTuan };
      })
    );
  };

  const chonHangNgay = (id: string) => {
    setDanhSachThuoc((previous) =>
      previous.map((item) =>
        item.id === id
          ? { ...item, thuTrongTuan: [0, 1, 2, 3, 4, 5, 6] }
          : item
      )
    );
  };

  // ================= QUÉT / CHỌN ẢNH - XEM TRƯỚC =================
  const handleOCR = async (source: "camera" | "library") => {
    try {
      setDangQuet(true);

      let imageUri: string | null = null;
      let mimeType = "image/jpeg";

      if (source === "camera") {
        // Ưu tiên bộ quét tài liệu native (Android ML Kit / iOS VisionKit), fallback sang camera thường
        if (CameraView?.isDocumentScannerAvailable) {
          const result = await CameraView.scanDocumentAsync({
            requestPdf: false,
          });

          if (!result || !result.pages || result.pages.length === 0) {
            return;
          }

          imageUri = result.pages[0];
        } else {
          const permission =
            await ImagePicker.requestCameraPermissionsAsync();

          if (!permission.granted) {
            Alert.alert(
              "Quyền camera",
              "Bạn cần cấp quyền camera để chụp ảnh đơn thuốc."
            );
            return;
          }

          const result = await ImagePicker.launchCameraAsync({
            mediaTypes: ["images"],
            quality: 0.7,
          });

          if (result.canceled || !result.assets?.[0]?.uri) {
            return;
          }

          imageUri = result.assets[0].uri;
          mimeType = result.assets[0].mimeType || "image/jpeg";
        }
      } else {
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ["images"],
          base64: false,
          quality: 0.7,
        });

        if (result.canceled) return;

        const image = result.assets?.[0];
        if (!image?.uri) {
          Alert.alert("Lỗi", "Không lấy được đường dẫn ảnh.");
          return;
        }

        imageUri = image.uri;
        mimeType = image.mimeType || "image/jpeg";
      }

      if (!imageUri) {
        Alert.alert("Lỗi", "Không tìm thấy ảnh.");
        return;
      }

      // Chỉ mở xem trước; chưa gửi ảnh lên OCR
      setAnhXemTruoc(imageUri);
      setMimeXemTruoc(mimeType);
    } catch (error: any) {
      console.log("Lỗi quét/chọn ảnh:", error);
      Alert.alert(
        "Lỗi quét ảnh",
        error?.message || "Không thể quét hoặc chọn ảnh."
      );
    } finally {
      setDangQuet(false);
    }
  };

  // ================= XÁC NHẬN ẢNH VÀ GỬI OCR =================
  const xacNhanOCR = async () => {
    if (!anhXemTruoc) {
      Alert.alert("Thông báo", "Bạn chưa có ảnh để nhận diện.");
      return;
    }

    try {
      setDangQuet(true);

      let imageBase64 = "";

      if (anhXemTruoc.startsWith("data:")) {
        imageBase64 = anhXemTruoc.replace(/^data:image\/\w+;base64,/, "");
      } else {
        imageBase64 = await FileSystem.readAsStringAsync(
          anhXemTruoc,
          { encoding: FileSystem.EncodingType.Base64 }
        );
      }

      if (!imageBase64) {
        throw new Error("Không đọc được dữ liệu ảnh.");
      }

      const response: any = await api("/don-thuoc/quet", {
        method: "POST",
        body: JSON.stringify({
          imageBase64,
          mimeType: mimeXemTruoc || "image/jpeg",
        }),
      });

      if (!response?.success || !Array.isArray(response.data)) {
        throw new Error(
          response?.message || "Không nhận được kết quả OCR."
        );
      }

      const medications = response.data;

      if (medications.length === 0) {
        Alert.alert(
          "Thông báo",
          "Không nhận diện được thuốc trong đơn."
        );
        return;
      }

      const danhSachMoi: Medicine[] = medications.map(
        (medicine: any, index: number) => {
          return {
            id: `${Date.now()}-${index}-${Math.random()}`,
            tenThuoc: medicine.tenThuoc || "",
            mauSac: "",
            gioUong: goiYGio(
              medicine.thoiGianUong,
              thoiGianUong
            ),
            lieuDung: medicine.lieuDung || "",
            soLuong: laySoLuongMoiLan(String(medicine.lieuDung || "")),
            tongSoVien:
              medicine.tongSoLuong != null
                ? String(medicine.tongSoLuong)
                : "",
            donViTong: medicine.donViTong || "",
            nhomTonKhoId: `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`,
            ngayBatDau: ngayHienTai(),
            thuTrongTuan: [0, 1, 2, 3, 4, 5, 6],
            truocSauAn:
              medicine.truocSauAn === "TRUOC" || medicine.truocSauAn === "SAU"
                ? medicine.truocSauAn
                : "KHONG",
            lieuDungTheoGio: Object.fromEntries(
              goiYGio(medicine.thoiGianUong, thoiGianUong).map((gio) => [
                gio,
                medicine.lieuDung || "",
              ])
            ),
            lanMoiNgay:
              medicine.lanMoiNgay != null
                ? String(medicine.lanMoiNgay)
                : "",
            ghiChu: String(medicine.ghiChu || "").trim(),
            congDung: medicine.congDung || "",
            nhomThuoc: medicine.nhomThuoc || "",
            tacDungPhu: medicine.tacDungPhu || "",
            chongChiDinh: medicine.chongChiDinh || "",
            luuY: medicine.luuY || "",
          };
        }
      );

      setDanhSachThuoc(danhSachMoi);
      setAnhXemTruoc(null);

      Alert.alert(
        "Quét đơn thuốc thành công 🎉",
        `Đã nhận diện ${danhSachMoi.length} thuốc.\n\nBạn hãy kiểm tra tên thuốc, liều dùng, số lần uống/ngày và giờ uống trước khi lưu.`
      );
    } catch (error: any) {
      console.log("Lỗi OCR:", error);
      Alert.alert(
        "Lỗi OCR",
        error?.message || "Không thể quét đơn thuốc."
      );
    } finally {
      setDangQuet(false);
    }
  };

  // ================= LƯU TẤT CẢ =================
  const handleSaveAll = async () => {
    if (laBenhNhan) {
      Alert.alert("Không có quyền", "Chỉ người thân được quản lý thông tin thuốc.");
      return;
    }

    if (!thongTinId) {
      Alert.alert(
        "Chưa chọn hồ sơ",
        "Vui lòng chọn hồ sơ bệnh nhân trước khi lưu thuốc.",
        [
          {
            text: "Chọn hồ sơ",
            onPress: () => router.push("/chon-benh-nhan" as any),
          },
          { text: "Đóng", style: "cancel" },
        ]
      );
      return;
    }

    if (danhSachThuoc.length === 0) {
      Alert.alert(
        "Thông báo",
        "Chưa có thuốc nào trong danh sách."
      );
      return;
    }

    if (thuocDangSuaId && danhSachThuoc.length !== 1) {
      Alert.alert("Không thể cập nhật", "Chỉ có thể cập nhật một thuốc mỗi lần.");
      return;
    }

    for (const medicine of danhSachThuoc) {
      if (!medicine.tenThuoc.trim()) {
        Alert.alert("Lỗi", "Có thuốc chưa nhập tên.");
        return;
      }

      if (medicine.gioUong.length === 0) {
        Alert.alert(
          "Lỗi",
          `Bạn chưa chọn giờ uống cho thuốc "${medicine.tenThuoc}".`
        );
        return;
      }

      if (!medicine.lieuDung.trim()) {
        Alert.alert("Lỗi", `Bạn chưa nhập liều dùng cho thuốc "${medicine.tenThuoc}".`);
        return;
      }

      if (!medicine.thuTrongTuan.length) {
        Alert.alert("Lỗi", `Bạn chưa chọn ngày uống cho thuốc "${medicine.tenThuoc}".`);
        return;
      }

      if (!/^\d{4}-\d{2}-\d{2}$/.test(medicine.ngayBatDau)) {
        Alert.alert("Lỗi", `Ngày bắt đầu của thuốc "${medicine.tenThuoc}" không hợp lệ.`);
        return;
      }
    }

    try {
      setDangLuu(true);

      // Xin quyền thông báo cục bộ chỉ trên điện thoại bệnh nhân
      const duocCapQuyenThongBao = laBenhNhan
        ? await xinQuyenThongBao()
        : false;
      let tongBanGhi = 0;
      let tongThongBao = 0;

      for (const medicine of danhSachThuoc) {
        const parsedLanMoiNgay = Number(medicine.lanMoiNgay);
        const lanMoiNgayHopLe =
          Number.isInteger(parsedLanMoiNgay) && parsedLanMoiNgay > 0
            ? parsedLanMoiNgay
            : medicine.gioUong.length;

        const gioUongCanLuu = thuocDangSuaId
          ? [medicine.gioUong[0]]
          : medicine.gioUong;
        for (const gio of gioUongCanLuu) {
          const lieuDung = medicine.lieuDung.trim();
          const medicationPayload = {
              thongTinId,
              tenThuoc: medicine.tenThuoc.trim(),
              mauThuoc: medicine.mauSac.trim() || null,
              lieuDung,
              soLuong: Number(medicine.soLuong) || 1,
              tongSoVien: medicine.tongSoVien ? Number(medicine.tongSoVien) : null,
              nhomTonKhoId: medicine.nhomTonKhoId,
              ngayBatDau: medicine.ngayBatDau,
              thuTrongTuan: medicine.thuTrongTuan,
              truocSauAn: medicine.truocSauAn,
              ghiChu: medicine.ghiChu || null,
              nhomThuoc: medicine.nhomThuoc || null,
              congDung: medicine.congDung || null,
              chongChiDinh: medicine.chongChiDinh || null,
              tacDungPhu: medicine.tacDungPhu || null,
              luuY: medicine.luuY || null,
              lanMoiNgay: lanMoiNgayHopLe,
              gioUong: gio,
            };
          const saved = await api(
            thuocDangSuaId ? `/thuoc/${thuocDangSuaId}` : "/thuoc",
            {
              method: thuocDangSuaId ? "PUT" : "POST",
              body: JSON.stringify(medicationPayload),
            }
          );
          tongBanGhi++;

          // Tạo lịch nhắc cục bộ, chỉ trên điện thoại bệnh nhân
          if (!thuocDangSuaId && laBenhNhan && duocCapQuyenThongBao) {
            try {
              // Hủy lịch HappyCare cũ trùng tên thuốc và giờ trước khi tạo lịch mới
              await huyLichTheoTenVaGio(medicine.tenThuoc.trim(), gio);
              await datLichNhacThuoc({
                thuocId: saved?.data?.ID ? String(saved.data.ID) : undefined,
                tenThuoc: medicine.tenThuoc.trim(),
                soLuong: lieuDung,
                gio,
                thongTin: medicine.ghiChu || undefined,
                ngayBatDau: medicine.ngayBatDau,
                thuTrongTuan: medicine.thuTrongTuan,
              });
              tongThongBao++;
            } catch (loiThongBao: any) {
              console.log("Lỗi tạo lịch thông báo:", loiThongBao);
            }
          }
        }
      }

      Alert.alert(
        "Thành công 💚",
        thuocDangSuaId
          ? "Đã cập nhật thông tin thuốc."
          : !laBenhNhan
          ? `Đã lưu ${danhSachThuoc.length} thuốc và ${tongBanGhi} lịch uống cho bệnh nhân.`
          : duocCapQuyenThongBao
          ? `Đã lưu ${danhSachThuoc.length} thuốc, ${tongBanGhi} lịch uống và tạo ${tongThongBao} lịch nhắc trên điện thoại.`
          : `Đã lưu ${danhSachThuoc.length} thuốc và ${tongBanGhi} lịch uống.\n\nBạn chưa cấp quyền thông báo nên điện thoại chưa tạo lịch nhắc uống thuốc.`
      );

      setDanhSachThuoc([]);

      router.push("/(tabs)/DanhSachThuoc");

    } catch (error: any) {
      console.log("Lỗi lưu thuốc:", error);

      Alert.alert(
        "Lỗi lưu thuốc",
        error?.message ||
          "Không thể lưu tất cả thuốc. Có thể một số thuốc đã lưu trước khi xảy ra lỗi."
      );
    } finally {
      setDangLuu(false);
    }
  };

  if (laBenhNhan) {
    return (
      <View style={[styles.container, { justifyContent: "center", padding: 24 }]}>
        <Text style={{ fontSize: 24, fontWeight: "800", color: "#225C43", textAlign: "center" }}>
          Người thân quản lý thuốc
        </Text>
        <Text style={{ fontSize: 18, color: "#506576", textAlign: "center", marginTop: 12 }}>
          Màn hình thêm và sửa thuốc chỉ dành cho người thân.
        </Text>
        <TouchableOpacity style={styles.saveButton} onPress={() => router.back()}>
          <Text style={styles.saveButtonText}>Quay lại</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ================= GIAO DIỆN =================
  return (
    <View style={styles.container}>
      <Modal
        visible={!!anhXemTruoc}
        transparent
        animationType="fade"
        onRequestClose={() => setAnhXemTruoc(null)}
      >
        <View style={styles.previewOverlay}>
          <View style={styles.previewCard}>
            <Text style={styles.previewTitle}>Kiểm tra ảnh đơn thuốc</Text>
            <Text style={styles.previewSubtitle}>
              Hãy đảm bảo ảnh rõ, đủ sáng và không bị mất nội dung trước khi nhận diện.
            </Text>

            {anhXemTruoc ? (
              <Image
                source={{ uri: anhXemTruoc }}
                style={styles.previewImage}
                resizeMode="contain"
              />
            ) : null}

            <TouchableOpacity
              activeOpacity={0.85}
              style={styles.previewUseButton}
              onPress={xacNhanOCR}
              disabled={dangQuet || dangLuu}
            >
              <Text style={styles.previewUseText}>
                {dangQuet ? "⏳ ĐANG NHẬN DIỆN..." : "✓ DÙNG ẢNH NÀY"}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.85}
              style={styles.previewRetakeButton}
              onPress={() => {
                setAnhXemTruoc(null);
                handleOCR("camera");
              }}
              disabled={dangQuet || dangLuu}
            >
              <Text style={styles.previewRetakeText}>↻ QUÉT LẠI</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <ScrollView
        contentContainerStyle={styles.form}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* HEADER */}
        <View style={styles.header}>
          <View style={styles.headerIcon}>
            <Text style={styles.headerEmoji}>💊</Text>
          </View>

          <Text style={styles.title}>
            {thuocDangSuaId ? "Sửa thuốc" : "Thêm thuốc"}
          </Text>

          <Text style={styles.subtitle}>
            {benhNhanDangChon?.HOTEN
              ? `Đang nhập đơn thuốc cho: ${benhNhanDangChon.HOTEN}`
              : "Quản lý thuốc và lịch uống dễ dàng cùng HappyCare."}
          </Text>

          <TouchableOpacity
            style={{
              marginTop: 12,
              backgroundColor: "#E0F2FE",
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: 999,
            }}
            onPress={() =>
              docVanBan(
                "Để thêm thuốc tự động, hãy bấm Quét tài liệu đơn thuốc hoặc Chọn ảnh từ thư viện. Bạn cũng có thể bấm Thêm thuốc thủ công, điền tên thuốc, liều lượng, chọn buổi uống rồi bấm nút Lưu thuốc ở cuối trang."
              )
            }
          >
            <Text style={{ color: "#0369A1", fontWeight: "800", fontSize: 13 }}>
              🔊 Nghe hướng dẫn nhập đơn thuốc
            </Text>
          </TouchableOpacity>
        </View>

        {!thuocDangSuaId && (
          <>
        {/* CÀI ĐẶT GIỜ */}
        <TouchableOpacity
          activeOpacity={0.85}
          style={styles.settingTimeButton}
          onPress={() =>
            router.push("/(tabs)/CaiDatThoiGian")
          }
          disabled={dangLuu || dangQuet}
        >
          <View style={styles.settingIconBox}>
            <Text style={{ fontSize: 24 }}>⏰</Text>
          </View>

          <View style={styles.settingContent}>
            <Text style={styles.settingTimeText}>
              Thiết lập thời gian
            </Text>

            <Text style={styles.settingSubText}>
              Tùy chỉnh giờ uống trong ngày
            </Text>
          </View>

          <Text style={styles.arrow}>›</Text>
        </TouchableOpacity>

        {/* HIỂN THỊ GIỜ */}
        <View style={styles.scheduleSummary}>
          <Text style={styles.summaryTitle}>
            🕒 Giờ uống đang thiết lập
          </Text>

          <View style={styles.summaryGrid}>
            {CAC_GIO_GOI_Y.map((item) => (
              <View
                key={item.label}
                style={[
                  styles.summaryItem,
                  { backgroundColor: item.bg },
                ]}
              >
                <Text style={styles.summaryIcon}>
                  {item.icon}
                </Text>

                <Text style={styles.summaryLabel}>
                  {item.label}
                </Text>

                <Text
                  style={[
                    styles.summaryTime,
                    { color: item.color },
                  ]}
                >
                  {item.time}
                </Text>
              </View>
            ))}
          </View>
        </View>

        {/* OCR */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionIcon}>📷</Text>

            <View style={{ flex: 1 }}>
              <Text style={styles.sectionTitle}>
                Quét đơn thuốc
              </Text>

              <Text style={styles.sectionSubtitle}>
                Nhận diện thông tin từ ảnh đơn thuốc
              </Text>
            </View>
          </View>

          <TouchableOpacity
            activeOpacity={0.85}
            style={styles.ocrButton}
            onPress={() => handleOCR("camera")}
            disabled={dangQuet || dangLuu}
          >
            <Text style={styles.ocrButtonText}>
              {dangQuet
                ? "⏳ ĐANG QUÉT ĐƠN THUỐC..."
                : "📄  Quét tài liệu đơn thuốc"}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.85}
            style={styles.libraryButton}
            onPress={() => handleOCR("library")}
            disabled={dangQuet || dangLuu}
          >
            <Text style={styles.libraryButtonText}>
              🖼️  Chọn ảnh từ thư viện
            </Text>
          </TouchableOpacity>

          <Text style={styles.note}>
            Hệ thống hỗ trợ nhận diện nhiều thuốc trong
            cùng một đơn. Hãy kiểm tra lại kết quả OCR.
          </Text>
        </View>

        {/* THÊM THỦ CÔNG */}
        <TouchableOpacity
          activeOpacity={0.85}
          style={styles.addMedicineButton}
          onPress={themThuocMoi}
          disabled={dangLuu || dangQuet}
        >
          <Text style={styles.addMedicineIcon}>＋</Text>

          <Text style={styles.addMedicineText}>
            Thêm thuốc thủ công
          </Text>
        </TouchableOpacity>
          </>
        )}

        {/* DANH SÁCH THUỐC */}
        {danhSachThuoc.map((medicine, index) => (
          <View
            key={medicine.id}
            style={styles.medicineCard}
          >
            {/* HEADER THUỐC */}
            <View style={styles.cardHeader}>
              <View style={styles.cardNumber}>
                <Text style={styles.cardNumberText}>
                  {index + 1}
                </Text>
              </View>

              <View style={styles.cardHeaderInfo}>
                <Text style={styles.cardTitle}>
                  Thuốc {index + 1}
                </Text>

                <Text style={styles.cardSubtitle}>
                  Thông tin và lịch uống
                </Text>
              </View>

              <TouchableOpacity
                onPress={() => xoaThuoc(medicine.id)}
                disabled={dangLuu}
                style={styles.deleteButton}
              >
                <Text style={styles.deleteText}>
                  ✕
                </Text>
              </TouchableOpacity>
            </View>

            {/* TÊN THUỐC */}
            <Text style={styles.label}>
              Tên thuốc <Text style={styles.required}>*</Text>
            </Text>

            <TextInput
              value={medicine.tenThuoc}
              onChangeText={(value) =>
                capNhatThuoc(
                  medicine.id,
                  "tenThuoc",
                  value
                )
              }
              style={styles.input}
              placeholder="Nhập tên thuốc"
              placeholderTextColor="#A3B3A9"
              editable={!dangLuu}
            />

            {/* LIỀU DÙNG CHUNG */}
            <Text style={styles.label}>
              Liều lượng mỗi lần uống <Text style={styles.required}>*</Text>
            </Text>
            <TextInput
              value={medicine.lieuDung}
              onChangeText={(value) => {
                capNhatThuoc(medicine.id, "lieuDung", value);
                capNhatThuoc(
                  medicine.id,
                  "soLuong",
                  laySoLuongMoiLan(value)
                );
                capNhatThuoc(
                  medicine.id,
                  "donViTong",
                  layDonViTong(value)
                );
              }}
              style={styles.input}
              placeholder="Ví dụ: 1 viên, 5 ml"
              placeholderTextColor="#8AA6C0"
              editable={!dangLuu}
            />

            <Text style={styles.label}>
              Tổng số lượng hiện có
            </Text>
            <TextInput
              value={
                medicine.tongSoVien
                  ? `${medicine.tongSoVien} ${layDonViHienThi(medicine)}`
                  : ""
              }
              onChangeText={(value) => {
                const soLuong = value.replace(/\D/g, "");
                capNhatThuoc(medicine.id, "tongSoVien", soLuong);
              }}
              style={styles.input}
              placeholder={`14 ${layDonViHienThi(medicine)}`}
              keyboardType="number-pad"
              editable={!dangLuu}
            />

            <Text style={styles.label}>Ngày bắt đầu uống</Text>
            <TextInput
              value={medicine.ngayBatDau}
              onChangeText={(value) => capNhatThuoc(medicine.id, "ngayBatDau", value)}
              style={styles.input}
              placeholder="YYYY-MM-DD"
              editable={!dangLuu}
            />

            <Text style={styles.label}>Ngày uống trong tuần</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
              <TouchableOpacity
                onPress={() => chonHangNgay(medicine.id)}
                style={{ padding: 10, borderRadius: 10, backgroundColor: medicine.thuTrongTuan.length === 7 ? "#DDF3E8" : "#F2F5F7" }}
              >
                <Text style={{ fontWeight: "700" }}>Hằng ngày</Text>
              </TouchableOpacity>
              {CAC_NGAY.map((day) => {
                const selected = medicine.thuTrongTuan.includes(day.value);
                return (
                  <TouchableOpacity
                    key={day.label}
                    onPress={() => toggleNgayUong(medicine.id, day.value)}
                    style={{ padding: 10, minWidth: 42, alignItems: "center", borderRadius: 10, backgroundColor: selected ? "#DDF3E8" : "#F2F5F7" }}
                  >
                    <Text style={{ fontWeight: "700" }}>{day.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.label}>Thời điểm so với bữa ăn</Text>
            <View style={{ flexDirection: "row", gap: 8, marginBottom: 14 }}>
              {([
                ["TRUOC", "Trước ăn"],
                ["SAU", "Sau ăn"],
                ["KHONG", "Không liên quan"],
              ] as const).map(([value, label]) => (
                <TouchableOpacity
                  key={value}
                  onPress={() => capNhatThuoc(medicine.id, "truocSauAn", value)}
                  style={{ flex: 1, padding: 10, alignItems: "center", borderRadius: 10, backgroundColor: medicine.truocSauAn === value ? "#DDF3E8" : "#F2F5F7" }}
                >
                  <Text style={{ textAlign: "center", fontWeight: "700" }}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.label}>Ghi chú của bác sĩ</Text>
            <TextInput
              value={medicine.ghiChu}
              onChangeText={(value) => capNhatThuoc(medicine.id, "ghiChu", value)}
              style={[styles.input, { minHeight: 76, textAlignVertical: "top" }]}
              placeholder="Ví dụ: Uống với nhiều nước, không bẻ đôi viên thuốc"
              multiline
              editable={!dangLuu}
            />

            {/* MÀU THUỐC */}
            <Text style={styles.label}>
              Màu thuốc
            </Text>

            <TextInput
              value={medicine.mauSac}
              onChangeText={(value) =>
                capNhatThuoc(
                  medicine.id,
                  "mauSac",
                  value
                )
              }
              style={styles.input}
              placeholder="Nhập màu sắc thuốc"
              placeholderTextColor="#A3B3A9"
              editable={!dangLuu}
            />

            {/* GHI CHÚ OCR */}
            {medicine.ghiChu ? (
              <View style={styles.ocrNoteBox}>
                <Text style={styles.ocrNoteTitle}>
                  📋 Thông tin nhận diện
                </Text>

                <Text style={styles.ghiChuText}>
                  {medicine.ghiChu}
                </Text>
              </View>
            ) : null}

            {/* THÔNG TIN THUỐC */}
            {(
              medicine.congDung ||
              medicine.nhomThuoc ||
              medicine.tacDungPhu ||
              medicine.luuY
            ) ? (
              <View style={styles.thongTinThuocBox}>
                <TouchableOpacity
                  onPress={() =>
                    setChiTietMoRong((current) =>
                      current.includes(medicine.id)
                        ? current.filter((id) => id !== medicine.id)
                        : [...current, medicine.id]
                    )
                  }
                >
                  <Text style={styles.thongTinThuocTitle}>
                    💊 {chiTietMoRong.includes(medicine.id) ? "Thu gọn thông tin thuốc" : "Xem thêm thông tin thuốc"}
                  </Text>
                </TouchableOpacity>

                {chiTietMoRong.includes(medicine.id) && (
                  <>
                {medicine.congDung ? (
                  <View style={styles.thongTinItem}>
                    <Text style={styles.thongTinLabel}>
                      🎯 Công dụng
                    </Text>

                    <Text style={styles.thongTinText}>
                      {medicine.congDung}
                    </Text>
                  </View>
                ) : null}

                {medicine.nhomThuoc ? (
                  <View style={styles.thongTinItem}>
                    <Text style={styles.thongTinLabel}>
                      🧪 Nhóm thuốc
                    </Text>

                    <Text style={styles.thongTinText}>
                      {medicine.nhomThuoc}
                    </Text>
                  </View>
                ) : null}

                {medicine.tacDungPhu ? (
                  <View style={styles.thongTinItem}>
                    <Text style={styles.thongTinLabel}>
                      ⚠️ Tác dụng phụ
                    </Text>

                    <Text style={styles.thongTinText}>
                      {medicine.tacDungPhu}
                    </Text>
                  </View>
                ) : null}

                {medicine.chongChiDinh ? (
                  <View style={styles.thongTinItem}>
                    <Text style={styles.thongTinLabel}>
                      ⛔ Chống chỉ định
                    </Text>
                    <Text style={styles.thongTinText}>
                      {medicine.chongChiDinh}
                    </Text>
                  </View>
                ) : null}

                {medicine.luuY ? (
                  <View style={styles.thongTinItem}>
                    <Text style={styles.thongTinLabel}>
                      📌 Lưu ý
                    </Text>

                    <Text style={styles.thongTinText}>
                      {medicine.luuY}
                    </Text>
                  </View>
                ) : null}

                <Text style={styles.thongTinCanhBao}>
                  Thông tin tham khảo, không thay thế hướng dẫn
                  của bác sĩ hoặc dược sĩ.
                </Text>
                  </>
                )}
              </View>
            ) : null}

            {thuocDangSuaId ? (
              <>
                <Text style={styles.label}>Giờ uống</Text>
                <TextInput
                  value={medicine.gioUong[0] || ""}
                  onChangeText={(value) => capNhatThuoc(medicine.id, "gioUong", [value])}
                  style={styles.input}
                  placeholder="HH:mm"
                  editable={!dangLuu}
                />
              </>
            ) : (
            <>
            {/* GIỜ UỐNG */}
            <View style={styles.timeHeader}>
              <Text style={styles.label}>
                Giờ uống <Text style={styles.required}>*</Text>
              </Text>

              <Text style={styles.timeHint}>
                Chọn nhiều giờ
              </Text>
            </View>

            <Text style={styles.noteGio}>
              Chọn khung giờ phù hợp với hướng dẫn trên đơn thuốc.
            </Text>

            <View style={styles.khungGioUong}>
              {CAC_GIO_GOI_Y.map((item) => {
                const daChon = medicine.gioUong.includes(
                  item.time
                );

                return (
                  <TouchableOpacity
                    key={`${item.label}-${item.time}`}
                    activeOpacity={0.8}
                    onPress={() =>
                      toggleGioUong(
                        medicine.id,
                        item.time
                      )
                    }
                    disabled={dangLuu || dangQuet}
                    style={[
                      styles.nutGioUong,
                      {
                        backgroundColor: daChon
                          ? item.bg
                          : "#FFFFFF",
                        borderColor: daChon
                          ? item.color
                          : "#E1EAE4",
                      },
                    ]}
                  >
                    <Text style={styles.iconGio}>
                      {item.icon}
                    </Text>

                    <Text
                      style={[
                        styles.tenBuoi,
                        daChon && {
                          color: item.color,
                          fontWeight: "700",
                        },
                      ]}
                    >
                      {item.label}
                    </Text>

                    <Text
                      style={[
                        styles.gio,
                        daChon && {
                          color: item.color,
                        },
                      ]}
                    >
                      {item.time}
                    </Text>

                    {daChon && (
                      <View
                        style={[
                          styles.checkCircle,
                          { backgroundColor: item.color },
                        ]}
                      >
                        <Text style={styles.checkText}>
                          ✓
                        </Text>
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.selectedTimeBox}>
              <Text style={styles.selectedTimeText}>
                {medicine.gioUong.length > 0
                  ? `✓ Đã chọn ${medicine.gioUong.length} khung giờ: ${medicine.gioUong.join(", ")}`
                  : "Chưa chọn giờ uống"}
              </Text>
            </View>
            </>
            )}
          </View>
        ))}

        {/* NÚT LƯU */}
        {danhSachThuoc.length > 0 && (
          <TouchableOpacity
            activeOpacity={0.85}
            style={[
              styles.saveButton,
              (dangLuu || dangQuet) && {
                opacity: 0.6,
              },
            ]}
            onPress={handleSaveAll}
            disabled={dangLuu || dangQuet}
          >
            <Text style={styles.saveButtonText}>
              {dangLuu
                ? "⏳ ĐANG LƯU..."
                : thuocDangSuaId
                ? "💾  CẬP NHẬT THUỐC"
                : `💾  LƯU ${danhSachThuoc.length} THUỐC`}
            </Text>
          </TouchableOpacity>
        )}

        {/* LƯU Ý */}
        <View style={styles.warningBox}>
          <Text style={styles.warningIcon}>
            ⚠️
          </Text>

          <Text style={styles.warningText}>
            Hãy đối chiếu liều dùng và giờ uống với đơn thuốc
            hoặc hướng dẫn của bác sĩ trước khi lưu.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

// ================= STYLE =================
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F2F7FC",
  },

  form: {
    padding: 20,
    paddingBottom: 45,
  },

  // HEADER
  header: {
    alignItems: "center",
    paddingTop: 10,
    paddingBottom: 24,
  },

  headerIcon: {
    width: 76,
    height: 76,
    borderRadius: 25,
    backgroundColor: "#E5F0FF",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 14,
  },

  headerEmoji: {
    fontSize: 36,
  },

  title: {
    fontSize: 26,
    fontWeight: "800",
    color: "#225C43",
    textAlign: "center",
    textTransform: "capitalize",
  },

  subtitle: {
    textAlign: "center",
    color: "#7B9185",
    fontSize: 14,
    lineHeight: 22,
    marginTop: 10,
  },

  // THIẾT LẬP GIỜ
  settingTimeButton: {
    backgroundColor: "#FFFFFF",
    flexDirection: "row",
    alignItems: "center",
    padding: 15,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#E1EEE5",
    marginBottom: 18,
  },

  settingIconBox: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: "#E4F5EC",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 13,
  },

  settingContent: {
    flex: 1,
  },

  settingTimeText: {
    fontSize: 16,
    fontWeight: "800",
    color: "#347255",
  },

  settingSubText: {
    fontSize: 12,
    color: "#7F9AB3",
    marginTop: 5,
  },

  arrow: {
    fontSize: 28,
    color: "#79A58A",
    marginLeft: 8,
  },

  // TÓM TẮT GIỜ
  scheduleSummary: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: "#E5EFE8",
    marginBottom: 22,
  },

  summaryTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: "#315E48",
    marginBottom: 14,
  },

  summaryGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: 10,
  },

  summaryItem: {
    width: "48%",
    borderRadius: 15,
    paddingVertical: 13,
    alignItems: "center",
  },

  summaryIcon: {
    fontSize: 22,
  },

  summaryLabel: {
    color: "#73867A",
    fontSize: 12,
    marginTop: 5,
  },

  summaryTime: {
    fontSize: 19,
    fontWeight: "800",
    marginTop: 5,
  },

  // SECTION
  sectionCard: {
    backgroundColor: "#FFFFFF",
    padding: 17,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: "#E5EFE8",
    marginBottom: 20,
  },

  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 17,
  },

  sectionIcon: {
    fontSize: 28,
    marginRight: 12,
  },

  sectionTitle: {
    fontSize: 17,
    fontWeight: "800",
    color: "#315E48",
  },

  sectionSubtitle: {
    fontSize: 12,
    color: "#7F9AB3",
    marginTop: 4,
  },

  // OCR
  ocrButton: {
    backgroundColor: "#2675C7",
    paddingVertical: 16,
    borderRadius: 16,
    alignItems: "center",
    marginBottom: 12,
  },

  ocrButtonText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "800",
  },

  libraryButton: {
    backgroundColor: "#E8F5EE",
    paddingVertical: 15,
    borderRadius: 16,
    alignItems: "center",
    marginBottom: 10,
  },

  libraryButtonText: {
    color: "#39765A",
    fontSize: 15,
    fontWeight: "800",
  },

  note: {
    fontSize: 12,
    color: "#82968A",
    lineHeight: 19,
    marginTop: 5,
  },

  // THÊM THỦ CÔNG
  addMedicineButton: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1.5,
    borderColor: "#36966A",
    borderStyle: "dashed",
    paddingVertical: 17,
    borderRadius: 18,
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "center",
    marginBottom: 22,
  },

  addMedicineIcon: {
    fontSize: 22,
    color: "#36966A",
    fontWeight: "800",
    marginRight: 8,
  },

  addMedicineText: {
    color: "#36966A",
    fontSize: 16,
    fontWeight: "800",
  },

  // CARD THUỐC
  medicineCard: {
    backgroundColor: "#FFFFFF",
    padding: 18,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "#DCEEE3",
    marginBottom: 22,
    shadowColor: "#426B52",
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },

  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 22,
  },

  cardNumber: {
    width: 45,
    height: 45,
    borderRadius: 15,
    backgroundColor: "#E5F0FF",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },

  cardNumberText: {
    fontSize: 18,
    fontWeight: "800",
    color: "#36966A",
  },

  cardHeaderInfo: {
    flex: 1,
  },

  cardTitle: {
    fontSize: 19,
    fontWeight: "800",
    color: "#315E48",
  },

  cardSubtitle: {
    fontSize: 12,
    color: "#7F9AB3",
    marginTop: 4,
  },

  deleteButton: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: "#FFF0F0",
    alignItems: "center",
    justifyContent: "center",
  },

  deleteText: {
    color: "#D9534F",
    fontWeight: "800",
    fontSize: 18,
  },

  // INPUT
  label: {
    fontSize: 14,
    fontWeight: "800",
    marginBottom: 8,
    color: "#244C72",
  },

  required: {
    color: "#E56C6C",
  },

  input: {
    borderWidth: 1,
    borderColor: "#D8E5F2",
    marginBottom: 18,
    paddingHorizontal: 15,
    paddingVertical: 13,
    fontSize: 15,
    borderRadius: 15,
    backgroundColor: "#FFFFFF",
    width: "100%",
    minHeight: 50,
    color: "#244C72",
  },

  stockRow: {
    flexDirection: "row",
    alignItems: "center",
  },

  stockInput: {
    width: "78%",
    marginRight: 12,
  },

  stockUnit: {
    color: "#244C72",
    fontSize: 16,
    fontWeight: "700",
  },

  // GHI CHÚ OCR
  ocrNoteBox: {
    backgroundColor: "#FFF9E9",
    borderRadius: 16,
    padding: 13,
    marginBottom: 18,
  },

  ocrNoteTitle: {
    fontWeight: "800",
    color: "#96763A",
    fontSize: 13,
    marginBottom: 7,
  },

  ghiChuText: {
    color: "#786744",
    fontSize: 13,
    lineHeight: 20,
  },

  // THÔNG TIN THUỐC
  thongTinThuocBox: {
    backgroundColor: "#F0F8FF",
    borderRadius: 18,
    padding: 15,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: "#D9EAF7",
  },

  thongTinThuocTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#35678A",
    marginBottom: 15,
  },

  thongTinItem: {
    marginBottom: 14,
  },

  thongTinLabel: {
    fontSize: 14,
    fontWeight: "800",
    color: "#3D6885",
    marginBottom: 6,
  },

  thongTinText: {
    fontSize: 13,
    color: "#496779",
    lineHeight: 21,
  },

  thongTinCanhBao: {
    fontSize: 11,
    color: "#8096A5",
    lineHeight: 18,
    fontStyle: "italic",
    marginTop: 4,
  },

  // GIỜ UỐNG
  timeHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },

  timeHint: {
    color: "#7F9AB3",
    fontSize: 11,
    marginBottom: 8,
  },

  noteGio: {
    fontSize: 12,
    color: "#7F9AB3",
    lineHeight: 19,
    marginBottom: 12,
  },

  khungGioUong: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: 10,
  },

  nutGioUong: {
    width: "48%",
    paddingVertical: 15,
    paddingHorizontal: 10,
    borderRadius: 18,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 125,
    position: "relative",
  },

  iconGio: {
    fontSize: 27,
    marginBottom: 7,
  },

  tenBuoi: {
    fontSize: 13,
    color: "#58738E",
    fontWeight: "500",
  },

  gio: {
    fontSize: 21,
    fontWeight: "800",
    color: "#2463A6",
    marginTop: 7,
  },

  checkCircle: {
    position: "absolute",
    right: 9,
    top: 9,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },

  checkText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "800",
  },

  selectedTimeBox: {
    backgroundColor: "#E9F3FF",
    borderRadius: 13,
    padding: 12,
    marginTop: 14,
  },

  selectedTimeText: {
    color: "#39765A",
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 19,
  },

  // LƯU
  saveButton: {
    backgroundColor: "#2675C7",
    paddingVertical: 18,
    borderRadius: 18,
    alignItems: "center",
    marginTop: 5,
    shadowColor: "#36966A",
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },

  saveButtonText: {
    color: "#FFFFFF",
    fontSize: 17,
    fontWeight: "800",
  },

  // LƯU Ý
  warningBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: "#FFF8E8",
    borderRadius: 17,
    padding: 15,
    marginTop: 22,
  },

  warningIcon: {
    fontSize: 19,
    marginRight: 10,
  },

  warningText: {
    flex: 1,
    color: "#8C7850",
    fontSize: 12,
    lineHeight: 20,
  },

  // XEM TRƯỚC ẢNH OCR
  previewOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.65)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  previewCard: {
    width: "100%",
    maxHeight: "90%",
    backgroundColor: "#FFFFFF",
    borderRadius: 22,
    padding: 18,
    alignItems: "center",
  },
  previewTitle: {
    fontSize: 20,
    fontWeight: "800",
    color: "#2463A6",
    textAlign: "center",
    marginBottom: 8,
  },
  previewSubtitle: {
    fontSize: 13,
    color: "#58738E",
    textAlign: "center",
    lineHeight: 20,
    marginBottom: 15,
  },
  previewImage: {
    width: "100%",
    height: 420,
    resizeMode: "contain",
    backgroundColor: "#F5F5F5",
    borderRadius: 12,
  },
  previewUseButton: {
    width: "100%",
    backgroundColor: "#2675C7",
    paddingVertical: 15,
    borderRadius: 14,
    alignItems: "center",
    marginTop: 15,
  },
  previewUseText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "800",
  },
  previewRetakeButton: {
    width: "100%",
    backgroundColor: "#E9F3FF",
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: "center",
    marginTop: 10,
  },
  previewRetakeText: {
    color: "#39765A",
    fontSize: 15,
    fontWeight: "700",
  },

});