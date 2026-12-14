
import { FontAwesome } from "@expo/vector-icons";
import {
  useRouter,
  useFocusEffect,
  useLocalSearchParams,
} from "expo-router";
import React, {
  useEffect,
  useState,
  useCallback,
  useRef,
  useMemo,
} from "react";
import {
  Alert,
  Image,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ActivityIndicator,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import axios from "axios";
import { api, guiLoiClient } from "../../services/api";
import { useAuth } from "../../services/auth";
import {
  dongBoLichNhacTuServer,
  huyLichTheoTenVaGio,
} from "../../services/notifications";
import { docVanBan } from "../../services/speech";

interface Thuoc {
  id: string;
  tenThuoc: string;
  soLuong: string;
  lieuDung: string;
  mauSac: string;
  gioUong: string;
  anhMauUrl?: string;
  tongSoVien: number | null;
  truocSauAn: string;
  ghiChu: string;
  ngayBatDau: string;
  thuTrongTuan: number[] | null;
  baoCaoId?: number;
  trangThai?: string;
  daBaoNguoiThan: boolean;
}

interface CaUong {
  id: string;
  gioUong: string;
  thuoc: Thuoc[];
}

interface KetQuaDoiChieu {
  anhDuDieuKien?: boolean;
  soVienQuanSat?: number | null;
  dacDiemQuanSat?: string | null;
  mucDoTuongDong?: string;
  nhanXet?: string;
  canhBao?: string;
  soVienDuKien?: number;
}

const CLOUDINARY_URL =
  "https://api.cloudinary.com/v1_1/yszpdxwd/image/upload";

const UPLOAD_PRESET = "rswv9uqe";

const LUA_CHON_XAC_NHAN = [
  "Đã uống đúng",
  "Chưa uống",
  "Không chắc",
];

function hienThiLieuDung(value: string) {
  return value.replace(/\s*\/\s*lần\s*/gi, "").trim();
}

function layDonViThuoc(lieuDung: string) {
  const match = String(lieuDung || "").match(
    /\b(viên|gói|chai|ống|ml|lọ|tuýp|túi|vỉ|hộp)\b/i
  );
  return match ? match[1].toLowerCase() : "viên";
}

function layNgayHomNay() {
  const now = new Date();

  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(now.getDate()).padStart(2, "0")}`;
}

function layNgayTrongTuan(value: unknown): number[] | null {
  if (value == null) return null;
  try {
    const days = typeof value === "string" ? JSON.parse(value) : value;
    return Array.isArray(days) ? days.map(Number) : null;
  } catch {
    return null;
  }
}

function layBuoi(gio: string) {
  const hour = Number(gio.slice(0, 2));
  if (hour < 11) return "Sáng";
  if (hour < 14) return "Trưa";
  if (hour < 18) return "Chiều";
  return "Tối";
}

function taoCacCa(thuocList: Thuoc[]): CaUong[] {
  const sorted = [...thuocList].sort((a, b) => a.gioUong.localeCompare(b.gioUong));
  const groups: CaUong[] = [];
  for (const medicine of sorted) {
    const previous = groups[groups.length - 1];
    const minute = (time: string) => {
      const [hour, mins] = time.split(":").map(Number);
      return hour * 60 + mins;
    };
    if (
      previous &&
      layBuoi(previous.gioUong) === layBuoi(medicine.gioUong) &&
      minute(medicine.gioUong) - minute(previous.gioUong) <= 30
    ) {
      previous.thuoc.push(medicine);
    } else {
      groups.push({
        id: `${layBuoi(medicine.gioUong)}-${medicine.gioUong}`,
        gioUong: medicine.gioUong,
        thuoc: [medicine],
      });
    }
  }
  return groups;
}

export default function DanhSachThuoc() {
  const router = useRouter();
  const { benhNhanDangChon, vaiTro } = useAuth();
  const thongTinId = benhNhanDangChon?.THONGTIN_ID;
  const laBenhNhan = vaiTro === "BENH_NHAN";

  // Nhận thông tin thuốc từ thông báo điện thoại
  const params = useLocalSearchParams<{
    tuThongBao?: string;
    thuocId?: string;
    tenThuoc?: string;
    gio?: string;
  }>();

  const [danhSachThuoc, setDanhSachThuoc] = useState<Thuoc[]>([]);
  const [caDangChonId, setCaDangChonId] = useState<string | null>(null);
  const [thuocThongBao, setThuocThongBao] = useState<Thuoc | null>(null);
  const [lastReminderThuoc, setLastReminderThuoc] =
    useState<Thuoc | null>(null);
  const [reminderCount, setReminderCount] = useState(0);

  const [dangXuLy, setDangXuLy] = useState(false);

  const [ketQuaDoiChieu, setKetQuaDoiChieu] =
    useState<KetQuaDoiChieu | null>(null);

  const [anhDaChup, setAnhDaChup] = useState<string | null>(null);

  const [cauHoiNgauNhien, setCauHoiNgauNhien] =
    useState<string | null>(null);

  const [traLoiCauHoi, setTraLoiCauHoi] =
    useState<string | null>(null);

  const [daTraLoiCauHoi, setDaTraLoiCauHoi] = useState(false);

  const [modalSauChup, setModalSauChup] = useState(false);
  const [caDoiChieu, setCaDoiChieu] = useState<CaUong | null>(null);

  const reminderDaPhatRef = useRef<string[]>([]);

  // ================= LOAD THUỐC =================

  const loadThuocList = useCallback(async () => {
    if (!thongTinId) {
      setDanhSachThuoc([]);
      return;
    }

    try {
      const [result, reportResult] = await Promise.all([
        api(`/thuoc?thongTinId=${thongTinId}`),
        api(`/bao-cao?thongTinId=${thongTinId}&tuNgay=${layNgayHomNay()}&denNgay=${layNgayHomNay()}`),
      ]);
      const reports = reportResult.data || [];

      const list: Thuoc[] = (result.data || []).map((item: any) => ({
        id: String(item.ID),
        tenThuoc: item.TENTHUOC,
        soLuong: String(item.SOLUONG ?? ""),
        lieuDung: String(item.LIEUDUNG ?? ""),
        mauSac: item.MAUTHUOC || "",
        gioUong: String(item.GIOUONG || "").slice(0, 5),
        anhMauUrl: item.ANH_MAU_URL || "",
        tongSoVien: item.TONG_SO_VIEN == null ? null : Number(item.TONG_SO_VIEN),
        truocSauAn: item.TRUOC_SAU_AN || "KHONG",
        ghiChu: item.GHI_CHU || "",
        ngayBatDau: String(item.NGAY_BAT_DAU || "").slice(0, 10),
        thuTrongTuan: layNgayTrongTuan(item.THU_TRONG_TUAN),
        baoCaoId: Number(reports.find((report: any) => Number(report.THUOC_ID) === Number(item.ID))?.ID) || undefined,
        trangThai: reports.find((report: any) => Number(report.THUOC_ID) === Number(item.ID))?.TRANGTHAI,
        daBaoNguoiThan: Number(reports.find((report: any) => Number(report.THUOC_ID) === Number(item.ID))?.DA_BAO_NGUOITHAN) === 1,
      }));

      setDanhSachThuoc(list);

      if (laBenhNhan) {
        dongBoLichNhacTuServer(list).catch(() => {});
      }
    } catch (error: any) {
      Alert.alert(
        laBenhNhan ? "Chưa tải được lịch" : "Lỗi",
        laBenhNhan
          ? "Không thể tải lịch thuốc lúc này. Vui lòng kiểm tra kết nối và thử lại."
          : error?.message || "Không thể tải danh sách thuốc"
      );
    }
  }, [thongTinId, laBenhNhan]);

  const thuocHomNay = useMemo(() => {
    const today = layNgayHomNay();
    const weekday = new Date().getDay();
    return danhSachThuoc.filter((item) =>
      (!item.ngayBatDau || item.ngayBatDau <= today) &&
      (!item.thuTrongTuan || item.thuTrongTuan.includes(weekday))
    );
  }, [danhSachThuoc]);
  const danhSachCa = useMemo(() => taoCacCa(thuocHomNay), [thuocHomNay]);
  const caDangChon = danhSachCa.find((ca) => ca.id === caDangChonId) || danhSachCa[0] || null;

  // ================= TẠO BÁO CÁO =================

  const taoBaoCaoHomNay = useCallback(async () => {
    if (!thongTinId) return;

    try {
      await api("/bao-cao/tao-theo-ngay", {
        method: "POST",
        body: JSON.stringify({
          thongTinId,
          ngayUong: layNgayHomNay(),
        }),
      });
    } catch (error) {
      console.log("Lỗi tạo báo cáo hôm nay:", error);
    }
  }, [thongTinId]);

  // ================= TẢI LẠI KHI MỞ MÀN HÌNH =================

  useFocusEffect(
    useCallback(() => {
      let dangTai = true;

      const taiDuLieu = async () => {
        await taoBaoCaoHomNay();

        if (dangTai) {
          await loadThuocList();
        }
      };

      taiDuLieu();

      return () => {
        dangTai = false;
      };
    }, [taoBaoCaoHomNay, loadThuocList])
  );

  // ================= NHẬN THÔNG BÁO VÀ MỞ MODAL =================

  useEffect(() => {
    if (params.tuThongBao !== "true") return;

    // Đợi tải xong danh sách thuốc
    if (danhSachThuoc.length === 0) return;

    const thuocId = String(params.thuocId || "");
    const tenThuoc = String(params.tenThuoc || "")
      .trim()
      .toLowerCase();
    const gio = String(params.gio || "").slice(0, 5);

    // Tìm thuốc theo ID trước
    const thuocCanNhac = danhSachThuoc.find((item) => {
      if (thuocId && item.id === thuocId) {
        return true;
      }

      // Nếu thông báo không có ID thì tìm theo tên và giờ
      return (
        !thuocId &&
        item.tenThuoc.trim().toLowerCase() === tenThuoc &&
        item.gioUong === gio
      );
    });

    if (!thuocCanNhac) {
      console.log("Không tìm thấy thuốc từ thông báo:", {
        thuocId,
        tenThuoc,
        gio,
      });

      Alert.alert(
        "Không tìm thấy thuốc",
        "Không tìm thấy thuốc tương ứng với thông báo. Bạn hãy kiểm tra lại danh sách thuốc."
      );

      return;
    }

    console.log(
      "Đã tìm thấy thuốc cần xác nhận:",
      thuocCanNhac
    );

    // Đánh dấu đã phát thông báo để không mở Modal trùng
    const [hour, minute] = thuocCanNhac.gioUong
      .split(":")
      .map(Number);

    const reminderKey =
      `${layNgayHomNay()}_${thuocCanNhac.id}_${hour}_${minute}`;
    const caTuThongBao = danhSachCa.find((ca) =>
      ca.thuoc.some((item) => item.id === thuocCanNhac.id)
    );
    if (caTuThongBao) {
      reminderDaPhatRef.current.push(`${layNgayHomNay()}_${caTuThongBao.id}`);
    }

    if (!reminderDaPhatRef.current.includes(reminderKey)) {
      reminderDaPhatRef.current.push(reminderKey);
    }

    const timer = setTimeout(() => {
      // Reset dữ liệu xác nhận cũ
      setKetQuaDoiChieu(null);
      setAnhDaChup(null);
      setCauHoiNgauNhien("Bạn đã uống đúng số lượng và loại thuốc của ca này chưa?");
      setTraLoiCauHoi(null);
      setDaTraLoiCauHoi(false);

      setModalSauChup(false);

      // Mở Modal đúng thuốc
      setLastReminderThuoc(thuocCanNhac);
      setReminderCount(1);
      setThuocThongBao(thuocCanNhac);

      // Xóa tham số sau khi xử lý để tránh mở lại
      router.setParams({
        tuThongBao: undefined,
        thuocId: undefined,
        tenThuoc: undefined,
        gio: undefined,
      });
    }, 0);

    return () => clearTimeout(timer);
  }, [
    params.tuThongBao,
    params.thuocId,
    params.tenThuoc,
    params.gio,
    danhSachThuoc,
    danhSachCa,
    router,
  ]);

  // ================= KIỂM TRA GIỜ UỐNG =================

  useEffect(() => {
    if (!laBenhNhan) return;

    const checkThuoc = () => {
      const now = new Date();
      const currentHour = now.getHours();
      const currentMinute = now.getMinutes();
      const today = layNgayHomNay();

      danhSachCa.forEach((ca) => {
        const [hour, minute] = ca.gioUong
          .split(":")
          .map(Number);

        if (
          hour === currentHour &&
          minute === currentMinute
        ) {
          const reminderKey = `${today}_${ca.id}`;

          if (
            reminderDaPhatRef.current.includes(reminderKey) ||
            ca.thuoc.every((item) => item.trangThai === "DA_UONG" || item.trangThai === "UONG_TRE")
          ) {
            return;
          }

          reminderDaPhatRef.current.push(reminderKey);

          const item = ca.thuoc[0];
          setThuocThongBao(item);
          setLastReminderThuoc(item);
          setReminderCount(1);

          setKetQuaDoiChieu(null);
          setAnhDaChup(null);
          setCauHoiNgauNhien("Bạn đã uống đúng số lượng và loại thuốc của ca này chưa?");
          setTraLoiCauHoi(null);
          setDaTraLoiCauHoi(false);
          setModalSauChup(false);
        }
      });
    };

    const initialTimer = setTimeout(checkThuoc, 0);

    const interval = setInterval(
      checkThuoc,
      60 * 1000
    );

    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
    };
  }, [danhSachCa, laBenhNhan]);

  // ================= NHẮC LẠI =================

  useEffect(() => {
    if (thuocThongBao && reminderCount > 0) {
      const hideTimer = setTimeout(() => {
        setThuocThongBao(null);
      }, 2 * 60 * 1000);

      return () => clearTimeout(hideTimer);
    }
  }, [thuocThongBao, reminderCount]);

  useEffect(() => {
    if (
      !thuocThongBao &&
      reminderCount > 0 &&
      reminderCount < 3
    ) {
      const delay =
        reminderCount === 1
          ? 2 * 60 * 1000
          : 5 * 60 * 1000;

      const showTimer = setTimeout(() => {
        if (lastReminderThuoc) {
          setThuocThongBao(lastReminderThuoc);
          setReminderCount((prev) => prev + 1);
        }
      }, delay);

      return () => clearTimeout(showTimer);
    }

    if (reminderCount >= 3) {
      const resetTimer = setTimeout(() => {
        setReminderCount(0);
        setLastReminderThuoc(null);
      }, 0);

      return () => clearTimeout(resetTimer);
    }
  }, [
    thuocThongBao,
    reminderCount,
    lastReminderThuoc,
  ]);

  // ================= CHỤP ẢNH =================

  const chupAnh = async () => {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        void guiLoiClient(new Error("Quyền camera bị từ chối."), "camera permission");
        Alert.alert("Quyền camera", "Bạn cần cấp quyền camera để chụp ảnh thuốc.");
        return null;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        quality: 0.8,
      });
      if (result.canceled || !result.assets?.length) return null;
      return result.assets[0].uri;
    } catch (error) {
      void guiLoiClient(error, "camera capture");
      Alert.alert("Không mở được camera", "Vui lòng thử lại hoặc nhờ người thân hỗ trợ.");
      return null;
    }
  };

  // ================= UPLOAD CLOUDINARY =================

  const uploadCloudinary = async (photoUri: string) => {
    const formData = new FormData();

    if (Platform.OS === "web") {
      const fileRes = await fetch(photoUri);
      const blob = await fileRes.blob();
      formData.append("file", blob, "thuoc.jpg");
    } else {
      formData.append(
        "file",
        {
          uri: photoUri,
          type: "image/jpeg",
          name: "thuoc.jpg",
        } as any
      );
    }

    formData.append("upload_preset", UPLOAD_PRESET);

    const cloudRes = await axios.post(
      CLOUDINARY_URL,
      formData,
      {
        headers: {
          "Content-Type": "multipart/form-data",
        },
      }
    );

    return cloudRes.data.secure_url;
  };

  // ================= LƯU ẢNH MẪU =================

  const handleSaveSample = async (thuoc: Thuoc) => {
    try {
      const photoUri = await chupAnh();

      if (!photoUri) return;

      setDangXuLy(true);

      const imageUrl = await uploadCloudinary(photoUri);

      await api(`/thuoc/${thuoc.id}/anh-mau`, {
        method: "PUT",
        body: JSON.stringify({
          anhMauUrl: imageUrl,
        }),
      });

      Alert.alert(
        "Thành công",
        "Đã lưu ảnh mẫu thuốc."
      );

      await loadThuocList();
    } catch (error: any) {
      void guiLoiClient(error, "Cloudinary sample upload");
      Alert.alert(
        "Lỗi",
        error?.response?.data?.message ||
          error?.message ||
          "Không thể lưu ảnh mẫu."
      );
    } finally {
      setDangXuLy(false);
    }
  };

  const handleCompareGroup = async (ca: CaUong) => {
    if (!laBenhNhan || !ca.thuoc.length) return;
    const photoUri = await chupAnh();
    if (!photoUri) return;

    setAnhDaChup(photoUri);
    setCaDoiChieu(ca);
    setThuocThongBao(null);
    setReminderCount(0);
    setLastReminderThuoc(null);
    setModalSauChup(true);
    setTraLoiCauHoi(null);
    setDaTraLoiCauHoi(false);
    setCauHoiNgauNhien("Bạn đã uống đúng số lượng và loại thuốc của ca này chưa?");
    setKetQuaDoiChieu({ nhanXet: "Đang đối chiếu ảnh của cả ca thuốc..." });
    setDangXuLy(true);

    try {
      const formData = new FormData();
      formData.append("thuocIds", JSON.stringify(ca.thuoc.map((item) => Number(item.id))));
      formData.append("anhHienTai", {
        uri: photoUri,
        type: "image/jpeg",
        name: "anh-ca-thuoc.jpg",
      } as any);
      const response = await api("/thuoc/ca/doi-chieu-anh", {
        method: "POST",
        body: formData,
      });
      setKetQuaDoiChieu(response?.data || {
        nhanXet: "Đã chụp ảnh. Hãy tự kiểm tra thuốc trước khi xác nhận.",
      });
    } catch (error) {
      void guiLoiClient(error, "medication group image comparison");
      setKetQuaDoiChieu({
        nhanXet: "AI chưa thể đối chiếu ảnh. Bạn vẫn có thể kiểm tra thuốc thực tế và chọn câu trả lời.",
        canhBao: "Kết quả AI không khả dụng.",
      });
    } finally {
      setDangXuLy(false);
    }
  };

  const handleConfirmGroup = async () => {
    if (!laBenhNhan || !thongTinId || !caDoiChieu || !traLoiCauHoi) return;
    try {
      setDangXuLy(true);
      const today = layNgayHomNay();
      await api("/bao-cao/tao-theo-ngay", {
        method: "POST",
        body: JSON.stringify({ thongTinId, ngayUong: today }),
      });
      const reports = await api(
        `/bao-cao?thongTinId=${thongTinId}&tuNgay=${today}&denNgay=${today}`
      );
      const medicationIds = new Set(caDoiChieu.thuoc.map((item) => Number(item.id)));
      const baoCaoIds = (reports.data || [])
        .filter((report: any) => medicationIds.has(Number(report.THUOC_ID)))
        .map((report: any) => Number(report.ID));
      if (baoCaoIds.length !== medicationIds.size) {
        throw new Error("Không tìm thấy đủ lịch uống thuốc của ca hôm nay.");
      }

      const anhXacNhanUrl = traLoiCauHoi === "Đã uống đúng" && anhDaChup
        ? await uploadCloudinary(anhDaChup)
        : null;
      await api("/bao-cao/ca/xac-nhan", {
        method: "POST",
        body: JSON.stringify({
          thongTinId,
          baoCaoIds,
          traLoi: traLoiCauHoi,
          anhXacNhanUrl,
        }),
      });

      setModalSauChup(false);
      setCaDoiChieu(null);
      setAnhDaChup(null);
      setTraLoiCauHoi(null);
      setDaTraLoiCauHoi(false);
      setKetQuaDoiChieu(null);
      await loadThuocList();
      Alert.alert(
        traLoiCauHoi === "Đã uống đúng" ? "Đã ghi nhận" : "Đã lưu câu trả lời",
        traLoiCauHoi === "Đã uống đúng"
          ? "Đã ghi nhận uống thuốc cho cả ca."
          : "Hệ thống chưa ghi nhận ca này là đã uống."
      );
    } catch {
      const message = "Chưa ghi nhận được ca thuốc. Vui lòng kiểm tra kết nối và thử lại, hoặc nhờ người thân hỗ trợ.";
      docVanBan(message);
      Alert.alert("Chưa thể xác nhận", message);
    } finally {
      setDangXuLy(false);
    }
  };

  const handleRequestFamily = async (ca: CaUong) => {
    if (!thongTinId || !laBenhNhan) return;
    try {
      const today = layNgayHomNay();
      await api("/bao-cao/tao-theo-ngay", {
        method: "POST",
        body: JSON.stringify({ thongTinId, ngayUong: today }),
      });
      const result = await api(
        `/bao-cao?thongTinId=${thongTinId}&tuNgay=${today}&denNgay=${today}`
      );
      const medicationIds = new Set(ca.thuoc.map((item) => Number(item.id)));
      const baoCaoIds = (result.data || [])
        .filter((report: any) => medicationIds.has(Number(report.THUOC_ID)))
        .map((report: any) => Number(report.ID));
      const response = await api("/bao-cao/ca/nho-nguoi-than", {
        method: "POST",
        body: JSON.stringify({ thongTinId, baoCaoIds }),
      });
      setThuocThongBao(null);
      Alert.alert("Đã gửi yêu cầu", response?.message || "Người thân đã được thông báo.");
    } catch {
      Alert.alert("Chưa gửi được yêu cầu", "Vui lòng kiểm tra kết nối hoặc liên hệ trực tiếp với người thân.");
    }
  };

  const handleApproveFamilyGroup = async (ca: CaUong) => {
    if (!thongTinId || laBenhNhan) return;
    try {
      const requestedItems = ca.thuoc.filter((item) => item.daBaoNguoiThan);
      const reportIds = requestedItems.map((item) => item.baoCaoId).filter((id): id is number => Boolean(id));
      if (!requestedItems.length || reportIds.length !== requestedItems.length) {
        throw new Error("Không tìm thấy đủ báo cáo của ca.");
      }
      await api("/bao-cao/ca/nguoi-than-duyet", {
        method: "POST",
        body: JSON.stringify({ thongTinId, baoCaoIds: reportIds }),
      });
      await loadThuocList();
      Alert.alert("Đã duyệt", "Đã ghi nhận xác nhận của người thân cho cả ca.");
    } catch (error: any) {
      Alert.alert("Chưa thể duyệt", error?.message || "Không thể duyệt ca thuốc.");
    }
  };

  // ================= TRẢ LỜI CÂU HỎI =================

  const handleTraLoiCauHoi = (luaChon: string) => {
    setTraLoiCauHoi(luaChon);
    setDaTraLoiCauHoi(true);
  };

  // ================= XÓA THUỐC =================

  const handleDelete = async (thuoc: Thuoc) => {
    Alert.alert(
      "Xóa thuốc",
      `Bạn có chắc muốn xóa ${thuoc.tenThuoc} không?`,
      [
        {
          text: "Hủy",
          style: "cancel",
        },
        {
          text: "Xóa",
          style: "destructive",
          onPress: async () => {
            try {
              await api(`/thuoc/${thuoc.id}`, {
                method: "DELETE",
              });

              await huyLichTheoTenVaGio(
                thuoc.tenThuoc,
                thuoc.gioUong
              );

              await loadThuocList();

              Alert.alert(
                "Thành công",
                "Đã xóa thuốc và hủy lịch nhắc tương ứng."
              );
            } catch (error: any) {
              Alert.alert(
                "Lỗi",
                error?.message || "Không thể xóa thuốc."
              );
            }
          },
        },
      ]
    );
  };

  // ================= ĐÓNG NHẮC =================

  const handleCloseReminder = () => {
    if (dangXuLy) return;

    setThuocThongBao(null);
    setKetQuaDoiChieu(null);
    setAnhDaChup(null);
    setCauHoiNgauNhien(null);
    setTraLoiCauHoi(null);
    setDaTraLoiCauHoi(false);
  };

  // ================= ĐÓNG MODAL SAU CHỤP =================

  const handleDongModalSauChup = () => {
    if (dangXuLy) return;

    setModalSauChup(false);
    setCaDoiChieu(null);

    setKetQuaDoiChieu(null);
    setAnhDaChup(null);
    setCauHoiNgauNhien(null);
    setTraLoiCauHoi(null);
    setDaTraLoiCauHoi(false);
  };

  const handleChupLai = () => {
    if (dangXuLy || !caDoiChieu) return;
    const ca = caDoiChieu;
    setModalSauChup(false);
    setKetQuaDoiChieu(null);
    setAnhDaChup(null);
    setTraLoiCauHoi(null);
    setDaTraLoiCauHoi(false);
    void handleCompareGroup(ca);
  };

  // ================= CHỤP LẠI =================

  const caNhac = thuocThongBao
    ? danhSachCa.find((ca) => ca.thuoc.some((item) => item.id === thuocThongBao.id))
    : null;

  // ================= GIAO DIỆN =================

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <View style={styles.headerIcon}>
            <FontAwesome
              name="medkit"
              size={25}
              color="#FFFFFF"
            />
          </View>

          <Text style={styles.headerEyebrow}>
            HAPPYCARE • SỨC KHỎE CỦA BẠN
          </Text>

          <Text style={styles.listTitle}>
            Tủ thuốc của tôi
          </Text>

          <Text style={styles.headerSubtitle}>
            {benhNhanDangChon?.HOTEN
              ? `Hồ sơ: ${benhNhanDangChon.HOTEN}`
              : "Theo dõi lịch uống thuốc mỗi ngày"}
          </Text>

          {!laBenhNhan && <TouchableOpacity
            style={{
              marginTop: 12,
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              backgroundColor: "rgba(255,255,255,0.22)",
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: 999,
            }}
            onPress={() =>
              docVanBan(
                danhSachThuoc.length === 0
                  ? "Hiện tại tủ thuốc chưa có thuốc nào. Hãy bấm nút Thêm thuốc mới ở dưới cùng để nhập hoặc quét đơn thuốc."
                  : `Tủ thuốc hiện có ${danhSachThuoc.length} lịch uống thuốc. Bác có thể bấm Chụp và lưu ảnh mẫu trên từng thẻ thuốc để hệ thống hỗ trợ nhận diện viên thuốc.`
              )
            }
          >
            <FontAwesome name="volume-up" size={18} color="#FFFFFF" />
            <Text style={{ color: "#FFFFFF", fontWeight: "800", fontSize: 13 }}>
              Nghe hướng dẫn tủ thuốc
            </Text>
          </TouchableOpacity>}
        </View>

        {!laBenhNhan && <View style={styles.summaryCard}>
          <View style={styles.summaryIcon}>
            <FontAwesome
              name="heartbeat"
              size={23}
              color="#168C83"
            />
          </View>

          <View style={styles.summaryTextWrap}>
            <Text style={styles.summaryLabel}>
              Thuốc đang quản lý
            </Text>

            <Text style={styles.summaryNumber}>
              {danhSachThuoc.length}
              <Text style={styles.summaryUnit}>
                {" "}loại thuốc
              </Text>
            </Text>
          </View>

          <View style={styles.summaryBadge}>
            <FontAwesome
              name="shield"
              size={13}
              color="#168C83"
            />
            <Text style={styles.summaryBadgeText}>
              An tâm
            </Text>
          </View>
        </View>}

        <View style={styles.sectionHeading}>
          <Text style={styles.sectionTitle}>
            {laBenhNhan ? "Ca uống thuốc hôm nay" : "Danh sách thuốc"}
          </Text>

          <Text style={styles.sectionCaption}>
            {laBenhNhan ? "Chọn một ca để xem các thuốc cần uống" : "Quản lý, lưu ảnh mẫu và nhắc lịch uống"}
          </Text>
        </View>

        {laBenhNhan ? (
          <View>
            {danhSachCa.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={[styles.emptyTitle, { fontSize: 22 }]}>Hôm nay không có ca uống thuốc</Text>
                <Text style={[styles.emptyText, { fontSize: 17 }]}>Hãy làm theo hướng dẫn của người thân hoặc bác sĩ.</Text>
              </View>
            ) : (
              <>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingBottom: 14 }}>
                  {danhSachCa.map((ca) => {
                    const selected = ca.id === caDangChon?.id;
                    const done = ca.thuoc.every((item) => item.trangThai === "DA_UONG" || item.trangThai === "UONG_TRE");
                    const late = !done && `${ca.gioUong}:00` < new Date().toTimeString().slice(0, 8);
                    return (
                      <TouchableOpacity
                        key={ca.id}
                        onPress={() => setCaDangChonId(ca.id)}
                        style={{
                          width: 190,
                          padding: 16,
                          borderRadius: 18,
                          borderWidth: 2,
                          borderColor: selected ? "#168C83" : "#DCE7E3",
                          backgroundColor: selected ? "#E9F7F1" : "#FFFFFF",
                        }}
                      >
                        <Text style={{ fontSize: 18, fontWeight: "900", color: "#1C433B" }}>
                          Ca {layBuoi(ca.gioUong)} · {ca.gioUong}
                        </Text>
                        <Text style={{ fontSize: 16, marginTop: 6 }}>
                          {ca.thuoc.length} loại thuốc
                        </Text>
                        <Text style={{ fontSize: 15, fontWeight: "800", marginTop: 6, color: done ? "#168C83" : late ? "#B54708" : "#506576" }}>
                          {done ? "Đã uống" : late ? "Trễ giờ" : "Sắp tới"}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                {caDangChon?.thuoc.map((item) => (
                  <View key={item.id} style={[styles.listItem, { padding: 18 }]}>
                    <View style={styles.cardTop}>
                      {item.anhMauUrl ? (
                        <Image source={{ uri: item.anhMauUrl }} style={{ width: 64, height: 64, borderRadius: 14 }} />
                      ) : (
                        <View style={[styles.medicineIcon, { width: 64, height: 64 }]}>
                          <FontAwesome name="medkit" size={28} color="#168C83" />
                        </View>
                      )}
                      <View style={styles.medicineInfo}>
                        <Text style={[styles.itemValue, { fontSize: 20 }]}>{item.tenThuoc}</Text>
                        <Text style={[styles.medicineMeta, { fontSize: 17 }]}>
                          {item.soLuong || "1"} {layDonViThuoc(item.lieuDung)} · {item.gioUong}
                        </Text>
                      </View>
                    </View>
                    {item.tongSoVien !== null && item.tongSoVien <= 5 && (
                      <Text style={{ color: "#B54708", fontSize: 17, fontWeight: "800", marginTop: 8 }}>
                        {item.tongSoVien === 0
                          ? "Đã hết thuốc"
                          : `Sắp hết thuốc · Còn ${item.tongSoVien} ${layDonViThuoc(item.lieuDung)}`}
                      </Text>
                    )}
                    <Text style={{ fontSize: 17, fontWeight: "800", color: "#254B43", marginTop: 10 }}>
                      {item.truocSauAn === "TRUOC" ? "Trước ăn" : item.truocSauAn === "SAU" ? "Sau ăn" : "Không liên quan bữa ăn"}
                    </Text>
                    {!!item.ghiChu && <Text style={{ fontSize: 16, color: "#455A64", marginTop: 6 }}>{item.ghiChu}</Text>}
                  </View>
                ))}

                {caDangChon && (
                  <TouchableOpacity
                    style={[styles.confirmButton, { minHeight: 68, marginTop: 8 }]}
                    onPress={() => handleCompareGroup(caDangChon)}
                    disabled={dangXuLy || caDangChon.thuoc.every((item) => item.trangThai === "DA_UONG" || item.trangThai === "UONG_TRE")}
                  >
                    <FontAwesome name="camera" size={23} color="#FFFFFF" />
                    <Text style={[styles.confirmText, { fontSize: 18 }]}>Chụp ảnh và xác nhận cả ca</Text>
                  </TouchableOpacity>
                )}
                {caDangChon && (
                  <TouchableOpacity
                    style={[styles.cancelButton, { minHeight: 52, marginTop: 10 }]}
                    onPress={() => handleRequestFamily(caDangChon)}
                    disabled={dangXuLy}
                  >
                    <Text style={[styles.cancelText, { fontSize: 17 }]}>Nhờ người thân xác nhận</Text>
                  </TouchableOpacity>
                )}
              </>
            )}
          </View>
        ) : danhSachThuoc.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIcon}>
              <FontAwesome
                name="medkit"
                size={35}
                color="#78BDB6"
              />
            </View>

            <Text style={styles.emptyTitle}>
              Chưa có thuốc nào
            </Text>

            <Text style={styles.emptyText}>
              Thêm thuốc để HappyCare giúp bạn theo dõi lịch uống.
            </Text>
          </View>
        ) : (
          danhSachThuoc.map((item, index) => (
            <View key={item.id} style={styles.listItem}>
              <View style={styles.cardTop}>
                <View
                  style={[
                    styles.medicineIcon,
                    {
                      backgroundColor:
                        index % 2 === 0
                          ? "#E3F5F1"
                          : "#EEF1FF",
                    },
                  ]}
                >
                  <FontAwesome
                    name="medkit"
                    size={22}
                    color={
                      index % 2 === 0
                        ? "#168C83"
                        : "#6878C8"
                    }
                  />
                </View>

                <View style={styles.medicineInfo}>
                  <Text
                    style={styles.itemValue}
                    numberOfLines={2}
                  >
                    {item.tenThuoc}
                  </Text>

                  <Text style={styles.medicineMeta}>
                    Liều dùng:{" "}
                    {hienThiLieuDung(item.lieuDung) ||
                      "Chưa có liều dùng"}
                  </Text>
                  {item.tongSoVien !== null && item.tongSoVien <= 5 && (
                    <Text style={{ color: "#B54708", fontSize: 15, fontWeight: "800", marginTop: 4 }}>
                      {item.tongSoVien === 0
                        ? "Đã hết thuốc"
                        : `Sắp hết · Còn ${item.tongSoVien} ${layDonViThuoc(item.lieuDung)}`}
                    </Text>
                  )}
                </View>

                <TouchableOpacity
                  style={styles.deleteButton}
                  onPress={() =>
                    router.push({
                      pathname: "/ThemThuoc",
                      params: { thuocId: item.id },
                    })
                  }
                  accessibilityLabel={`Sửa ${item.tenThuoc}`}
                >
                  <FontAwesome name="pencil" size={18} color="#168C83" />
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.deleteButton}
                  onPress={() => handleDelete(item)}
                  accessibilityLabel={`Xóa ${item.tenThuoc}`}
                >
                  <FontAwesome
                    name="trash-o"
                    size={19}
                    color="#E36B70"
                  />
                </TouchableOpacity>
              </View>

              <View style={styles.detailsRow}>
                <View style={styles.detailPill}>
                  <FontAwesome
                    name="clock-o"
                    size={15}
                    color="#168C83"
                  />
                  <Text style={styles.detailText}>
                    {item.gioUong}
                  </Text>
                </View>

                <View style={styles.detailPill}>
                  <FontAwesome
                    name="circle"
                    size={13}
                    color={item.mauSac ? "#8896A5" : "#168C83"}
                  />
                  <Text style={styles.detailText}>
                    {item.mauSac || "Chưa ghi màu"}
                  </Text>
                </View>
              </View>

              <View style={styles.sampleStatus}>
                <FontAwesome
                  name={
                    item.anhMauUrl
                      ? "check-circle"
                      : "camera"
                  }
                  size={16}
                  color={
                    item.anhMauUrl
                      ? "#168C83"
                      : "#D99A34"
                  }
                />

                <Text
                  style={[
                    styles.sampleStatusText,
                    {
                      color: item.anhMauUrl
                        ? "#168C83"
                        : "#D99A34",
                    },
                  ]}
                >
                  {item.anhMauUrl
                    ? "Đã lưu ảnh mẫu"
                    : "Chưa có ảnh mẫu"}
                </Text>
              </View>

              <TouchableOpacity
                style={styles.sampleButton}
                onPress={() => handleSaveSample(item)}
                disabled={dangXuLy}
              >
                <FontAwesome
                  name="camera"
                  size={17}
                  color="#FFFFFF"
                />

                <Text style={styles.sampleButtonText}>
                  {item.anhMauUrl
                    ? "Chụp lại ảnh mẫu"
                    : "Chụp và lưu ảnh mẫu"}
                </Text>
              </TouchableOpacity>
              {item.daBaoNguoiThan && (() => {
                const ca = danhSachCa.find((group) => group.thuoc.some((medicine) => medicine.id === item.id));
                return ca ? (
                  <TouchableOpacity
                    style={[styles.confirmButton, { marginTop: 10 }]}
                    onPress={() => handleApproveFamilyGroup(ca)}
                    disabled={dangXuLy}
                  >
                    <FontAwesome name="check-circle" size={18} color="#FFFFFF" />
                    <Text style={styles.confirmText}>Duyệt yêu cầu xác nhận của ca</Text>
                  </TouchableOpacity>
                ) : null;
              })()}
            </View>
          ))
        )}

        {!laBenhNhan && <TouchableOpacity
          style={styles.addButton}
          activeOpacity={0.85}
          onPress={() => router.push("/ThemThuoc")}
        >
          <FontAwesome
            name="plus-circle"
            size={21}
            color="#FFFFFF"
          />

          <Text style={styles.addButtonText}>
            Thêm thuốc mới
          </Text>

          <FontAwesome
            name="chevron-right"
            size={15}
            color="#FFFFFF"
          />
        </TouchableOpacity>}

        {!laBenhNhan && (
          <Text style={styles.footerNote}>
            Nhớ uống thuốc đúng theo hướng dẫn của bác sĩ.
          </Text>
        )}
      </ScrollView>

      {/* ================= MODAL NHẮC UỐNG ================= */}

      {thuocThongBao && (
        <Modal
          transparent
          animationType="fade"
          visible={!!thuocThongBao}
          onRequestClose={handleCloseReminder}
        >
          <View style={styles.modalContainer}>
            <View style={styles.modalBox}>
              <ScrollView
                showsVerticalScrollIndicator={false}
              >
                <View style={styles.reminderIcon}>
                  <FontAwesome
                    name="bell"
                    size={28}
                    color="#168C83"
                  />
                </View>

                <Text style={styles.modalTitle}>
                  Đã đến giờ uống thuốc ca {caNhac ? layBuoi(caNhac.gioUong) : ""}
                </Text>

                <Text style={[styles.reminderMedicine, { fontSize: 24 }]}>
                  {caNhac?.gioUong || thuocThongBao.gioUong}
                </Text>
                {(caNhac?.thuoc || [thuocThongBao]).map((medicine) => (
                  <View key={medicine.id} style={{ paddingVertical: 8, borderBottomWidth: 1, borderColor: "#E5ECE9" }}>
                    <Text style={{ fontSize: 19, fontWeight: "800", color: "#203D38" }}>
                      {medicine.tenThuoc} · {medicine.soLuong || "1"} viên
                    </Text>
                    <Text style={{ fontSize: 16, color: "#3D5550", marginTop: 4 }}>
                      {medicine.truocSauAn === "TRUOC" ? "Trước ăn" : medicine.truocSauAn === "SAU" ? "Sau ăn" : "Không liên quan bữa ăn"}
                      {medicine.ghiChu ? ` · ${medicine.ghiChu}` : ""}
                    </Text>
                  </View>
                ))}

                <Text style={styles.compareInfo}>
                  Đặt các viên thuốc của ca này lên khay và chụp một ảnh. Ảnh mẫu không bắt buộc.
                </Text>

                <TouchableOpacity
                  style={{
                    alignSelf: "center",
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                    backgroundColor: "#EFF6FF",
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    borderRadius: 999,
                    marginBottom: 12,
                  }}
                  onPress={() =>
                    docVanBan(
                      `Đã đến giờ uống ca ${caNhac ? layBuoi(caNhac.gioUong) : ""}, lúc ${caNhac?.gioUong || thuocThongBao.gioUong}. Hãy kiểm tra danh sách thuốc, lưu ý trước hoặc sau ăn, sau đó chụp một ảnh cho cả ca.`
                    )
                  }
                >
                  <FontAwesome name="volume-up" size={16} color="#0E6FD8" />
                  <Text
                    style={{
                      color: "#0E6FD8",
                      fontWeight: "800",
                      fontSize: 13,
                    }}
                  >
                    Nghe đọc hướng dẫn
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.confirmButton, dangXuLy && styles.disabledButton]}
                  disabled={dangXuLy || !caNhac}
                  onPress={() =>
                    caNhac && handleCompareGroup(caNhac)
                  }
                >
                  <FontAwesome
                    name="camera"
                    size={20}
                    color="#FFFFFF"
                  />

                  <Text style={styles.confirmText}>
                    Chụp một ảnh cho cả ca
                  </Text>
                </TouchableOpacity>

                {caNhac && (
                  <TouchableOpacity
                    style={[styles.cancelButton, { marginTop: 8 }]}
                    onPress={() => handleRequestFamily(caNhac)}
                    disabled={dangXuLy}
                  >
                    <Text style={[styles.cancelText, { fontSize: 16 }]}>Nhờ người thân xác nhận</Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  style={styles.cancelButton}
                  onPress={handleCloseReminder}
                  disabled={dangXuLy}
                >
                  <Text style={styles.cancelText}>
                    Đóng
                  </Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}

      {/* ================= MODAL RIÊNG SAU KHI CHỤP ẢNH ================= */}

      <Modal
        transparent
        animationType="fade"
        visible={modalSauChup}
        onRequestClose={handleDongModalSauChup}
      >
        <View style={styles.modalContainer}>
          <View style={styles.modalBox}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 10 }}
            >
              <View style={styles.questionCard}>
                <View style={styles.questionHeader}>
                  <FontAwesome
                    name="question-circle"
                    size={22}
                    color="#168C83"
                  />

                  <Text style={styles.questionTitle}>
                    Xác nhận uống thuốc
                  </Text>
                </View>

                <Text style={[styles.questionContent, { fontSize: 20, lineHeight: 28, fontWeight: "700" }]}>
                  {cauHoiNgauNhien ||
                    "Bạn đã uống đúng thuốc theo lịch nhắc chưa?"}
                </Text>

                {LUA_CHON_XAC_NHAN.map((luaChon) => (
                  <TouchableOpacity
                    key={luaChon}
                    style={[
                      styles.answerButton,
                      { minHeight: 58, justifyContent: "center" },
                      traLoiCauHoi === luaChon &&
                        styles.answerSelected,
                    ]}
                    onPress={() =>
                      handleTraLoiCauHoi(luaChon)
                    }
                    disabled={dangXuLy}
                  >
                    <Text
                      style={[
                        styles.answerText,
                        { fontSize: 18, fontWeight: "800" },
                        traLoiCauHoi === luaChon &&
                          styles.answerTextSelected,
                      ]}
                    >
                      {luaChon}
                    </Text>
                  </TouchableOpacity>
                ))}

                {daTraLoiCauHoi &&
                  traLoiCauHoi === "Đã uống đúng" && (
                    <View style={styles.successAnswer}>
                      <FontAwesome
                        name="check-circle"
                        size={20}
                        color="#168C83"
                      />

                      <Text style={styles.successAnswerText}>
                        Bạn đã xác nhận uống thuốc. Hãy bấm nút bên dưới để ghi nhận.
                      </Text>
                    </View>
                  )}

                {daTraLoiCauHoi &&
                  traLoiCauHoi === "Chưa uống" && (
                    <View style={styles.warningAnswer}>
                      <FontAwesome
                        name="exclamation-circle"
                        size={20}
                        color="#D98B32"
                      />

                      <Text style={styles.warningAnswerText}>
                        Chưa ghi nhận uống thuốc. Hãy uống theo hướng dẫn và không tự ý uống bù liều.
                      </Text>
                    </View>
                  )}

                {daTraLoiCauHoi &&
                  traLoiCauHoi === "Không chắc" && (
                    <View style={styles.warningAnswer}>
                      <FontAwesome
                        name="question-circle"
                        size={20}
                        color="#D98B32"
                      />

                      <Text style={styles.warningAnswerText}>
                        Chưa ghi nhận uống thuốc. Hãy kiểm tra lại trước khi quyết định dùng thuốc.
                      </Text>
                    </View>
                  )}
              </View>

              {traLoiCauHoi && (
                <TouchableOpacity
                  style={styles.confirmButton}
                  onPress={handleConfirmGroup}
                  disabled={dangXuLy}
                >
                  <FontAwesome
                    name="check-circle"
                    size={20}
                    color="#FFFFFF"
                  />

                  <Text style={styles.confirmText}>
                    {traLoiCauHoi === "Đã uống đúng"
                      ? "Ghi nhận đã uống cả ca"
                      : "Lưu câu trả lời"}
                  </Text>
                </TouchableOpacity>
              )}

              {ketQuaDoiChieu && (
                <View style={styles.resultCard}>
                  <Text style={styles.resultTitle}>
                    Kết quả đối chiếu ảnh
                  </Text>

                  <View style={styles.resultRow}>
                    <Text style={styles.resultLabel}>
                      Số viên quan sát được:
                    </Text>

                    <Text style={styles.resultValue}>
                      {ketQuaDoiChieu.soVienQuanSat == null
                        ? "Không xác định"
                        : ketQuaDoiChieu.soVienQuanSat}
                    </Text>
                  </View>

                  <View style={styles.resultRow}>
                    <Text style={styles.resultLabel}>
                      Mức độ tương đồng:
                    </Text>

                    <Text style={styles.resultValue}>
                      {ketQuaDoiChieu.mucDoTuongDong ||
                        "Không xác định"}
                    </Text>
                  </View>

                  <Text style={styles.resultLabel}>
                    Đặc điểm:
                  </Text>

                  <Text style={styles.resultContent}>
                    {ketQuaDoiChieu.dacDiemQuanSat ||
                      "Không có mô tả"}
                  </Text>

                  <Text style={styles.resultLabel}>
                    Nhận xét:
                  </Text>

                  <Text style={styles.resultContent}>
                    {ketQuaDoiChieu.nhanXet ||
                      "Không có nhận xét"}
                  </Text>

                  {ketQuaDoiChieu.canhBao ? (
                    <>
                      <Text style={styles.warningTitle}>
                        Cảnh báo
                      </Text>

                      <Text style={styles.warningText}>
                        {ketQuaDoiChieu.canhBao}
                      </Text>
                    </>
                  ) : null}

                  <Text style={styles.disclaimer}>
                    Kết quả AI chỉ mang tính hỗ trợ quan sát hình ảnh, không xác định chắc chắn thuốc và không chứng minh đã uống thuốc.
                  </Text>
                </View>
              )}

              {dangXuLy && (
                <View style={styles.loadingInline}>
                  <ActivityIndicator
                    size="small"
                    color="#168C83"
                  />

                  <Text style={styles.loadingText}>
                    Đang xử lý ảnh thuốc...
                  </Text>
                </View>
              )}

              <TouchableOpacity
                style={styles.retakeButton}
                onPress={handleChupLai}
                disabled={dangXuLy}
              >
                <FontAwesome
                  name="refresh"
                  size={17}
                  color="#168C83"
                />

                <Text style={styles.retakeText}>
                  Chụp lại ảnh
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.cancelButton}
                onPress={handleDongModalSauChup}
                disabled={dangXuLy}
              >
                <Text style={styles.cancelText}>
                  Đóng
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

// ================= STYLE =================

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#F4F8F8" },
  scrollArea: { flex: 1 },
  content: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 35,
  },

  header: {
    backgroundColor: "#168C83",
    borderRadius: 26,
    paddingHorizontal: 22,
    paddingTop: 24,
    paddingBottom: 26,
    alignItems: "center",
    marginBottom: 18,
  },
  headerIcon: {
    width: 54,
    height: 54,
    borderRadius: 18,
    backgroundColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 13,
  },
  headerEyebrow: {
    color: "#D8F4EF",
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.1,
  },
  listTitle: {
    fontSize: 27,
    fontWeight: "800",
    color: "#FFFFFF",
    marginTop: 7,
    textAlign: "center",
  },
  headerSubtitle: {
    fontSize: 14,
    color: "#E2F5F2",
    marginTop: 5,
    textAlign: "center",
  },

  summaryCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 17,
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 25,
    borderWidth: 1,
    borderColor: "#E6EEEE",
  },
  summaryIcon: {
    width: 46,
    height: 46,
    borderRadius: 15,
    backgroundColor: "#E3F5F1",
    alignItems: "center",
    justifyContent: "center",
  },
  summaryTextWrap: { flex: 1, marginLeft: 13 },
  summaryLabel: { fontSize: 13, color: "#75858A" },
  summaryNumber: {
    fontSize: 23,
    fontWeight: "800",
    color: "#183D3B",
    marginTop: 2,
  },
  summaryUnit: {
    fontSize: 14,
    fontWeight: "500",
    color: "#667A7A",
  },
  summaryBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#E8F6F2",
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 20,
  },
  summaryBadgeText: {
    color: "#168C83",
    fontWeight: "700",
    fontSize: 12,
  },

  sectionHeading: { marginBottom: 13 },
  sectionTitle: {
    color: "#193D3B",
    fontSize: 20,
    fontWeight: "800",
  },
  sectionCaption: {
    color: "#839392",
    fontSize: 13,
    marginTop: 4,
  },

  listItem: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 17,
    marginBottom: 13,
    borderWidth: 1,
    borderColor: "#E6EEEE",
  },
  cardTop: {
    flexDirection: "row",
    alignItems: "center",
  },
  medicineIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  medicineInfo: { flex: 1, marginLeft: 12 },
  itemValue: {
    color: "#183D3B",
    fontSize: 17,
    fontWeight: "800",
  },
  medicineMeta: {
    color: "#829190",
    fontSize: 13,
    marginTop: 5,
  },
  deleteButton: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: "#FFF0F0",
    alignItems: "center",
    justifyContent: "center",
  },

  detailsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 9,
    marginTop: 15,
  },
  detailPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: "#F2F8F7",
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  detailText: {
    color: "#4E6D69",
    fontWeight: "600",
    fontSize: 13,
  },

  sampleStatus: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 15,
  },
  sampleStatusText: {
    fontSize: 13,
    fontWeight: "700",
  },
  sampleButton: {
    backgroundColor: "#6878C8",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    padding: 13,
    borderRadius: 14,
    marginTop: 12,
  },
  sampleButtonText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 14,
  },

  emptyCard: {
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    padding: 28,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#E6EEEE",
  },
  emptyIcon: {
    width: 70,
    height: 70,
    borderRadius: 22,
    backgroundColor: "#E3F5F1",
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: {
    color: "#193D3B",
    fontWeight: "800",
    fontSize: 18,
    marginTop: 14,
  },
  emptyText: {
    color: "#839392",
    textAlign: "center",
    fontSize: 14,
    marginTop: 7,
    lineHeight: 21,
  },

  addButton: {
    backgroundColor: "#168C83",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    padding: 17,
    borderRadius: 17,
    marginTop: 10,
  },
  addButtonText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 16,
    flex: 1,
  },
  footerNote: {
    color: "#8A9B99",
    fontSize: 12,
    textAlign: "center",
    marginTop: 16,
  },

  modalContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "rgba(15,40,38,0.55)",
    padding: 15,
  },
  modalBox: {
    backgroundColor: "#FFFFFF",
    padding: 20,
    borderRadius: 25,
    width: "100%",
    maxHeight: "90%",
  },
  reminderIcon: {
    width: 65,
    height: 65,
    borderRadius: 22,
    backgroundColor: "#E3F5F1",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
    alignSelf: "center",
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: "#68817D",
    textAlign: "center",
  },
  reminderMedicine: {
    fontSize: 23,
    fontWeight: "800",
    color: "#183D3B",
    textAlign: "center",
    marginTop: 10,
  },
  modalDescription: {
    fontSize: 14,
    color: "#7A8988",
    marginTop: 8,
    textAlign: "center",
  },
  compareInfo: {
    color: "#68817D",
    fontSize: 14,
    lineHeight: 21,
    marginTop: 15,
    textAlign: "center",
  },

  confirmButton: {
    backgroundColor: "#168C83",
    flexDirection: "row",
    gap: 10,
    alignItems: "center",
    justifyContent: "center",
    width: "100%",
    padding: 15,
    borderRadius: 16,
    marginTop: 18,
  },
  confirmText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "800",
  },
  disabledButton: { backgroundColor: "#B0C5C2" },

  resultCard: {
    backgroundColor: "#F2F8F7",
    padding: 15,
    borderRadius: 18,
    marginTop: 18,
  },
  resultTitle: {
    color: "#183D3B",
    fontSize: 17,
    fontWeight: "800",
    marginBottom: 12,
  },
  resultRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 10,
    marginBottom: 10,
  },
  resultLabel: {
    color: "#57716D",
    fontWeight: "700",
    marginTop: 8,
  },
  resultValue: {
    color: "#168C83",
    fontWeight: "800",
    marginTop: 2,
  },
  resultContent: {
    color: "#526A67",
    lineHeight: 21,
    marginTop: 5,
  },
  warningTitle: {
    color: "#C27A22",
    fontWeight: "800",
    marginTop: 12,
  },
  warningText: {
    color: "#C27A22",
    lineHeight: 21,
    marginTop: 5,
  },
  disclaimer: {
    color: "#839392",
    fontSize: 12,
    lineHeight: 18,
    marginTop: 12,
    fontStyle: "italic",
  },

  retakeButton: {
    borderWidth: 1,
    borderColor: "#168C83",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    padding: 13,
    borderRadius: 15,
    marginTop: 15,
  },
  retakeText: {
    color: "#168C83",
    fontWeight: "800",
  },

  questionCard: {
    backgroundColor: "#E3F5F1",
    borderRadius: 17,
    padding: 14,
    marginTop: 5,
    borderWidth: 1,
    borderColor: "#DCECE9",
  },
  questionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    justifyContent: "center",
  },
  questionTitle: {
    color: "#168C83",
    fontSize: 16,
    fontWeight: "800",
  },
  questionContent: {
    color: "#183D3B",
    fontSize: 16,
    fontWeight: "700",
    lineHeight: 24,
    marginTop: 14,
    marginBottom: 12,
    textAlign: "center",
  },
  answerButton: {
    borderWidth: 1,
    borderColor: "#DCECE9",
    backgroundColor: "#FFFFFF",
    borderRadius: 13,
    padding: 14,
    marginTop: 9,
  },
  answerSelected: {
    backgroundColor: "#D1EBE5",
    borderColor: "#168C83",
    borderWidth: 1.5,
  },
  answerText: {
    color: "#526A67",
    fontSize: 15,
    fontWeight: "700",
    textAlign: "center",
  },
  answerTextSelected: { color: "#168C83" },

  successAnswer: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: "#E8F6F2",
    padding: 13,
    borderRadius: 13,
    marginTop: 15,
  },
  successAnswerText: {
    flex: 1,
    color: "#168C83",
    fontWeight: "600",
    lineHeight: 21,
  },
  warningAnswer: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: "#FFF7E9",
    padding: 13,
    borderRadius: 13,
    marginTop: 15,
  },
  warningAnswerText: {
    flex: 1,
    color: "#B77927",
    fontWeight: "600",
    lineHeight: 21,
  },

  cancelButton: {
    padding: 13,
    alignItems: "center",
    marginTop: 10,
  },
  cancelText: {
    color: "#7A8988",
    fontWeight: "700",
  },

  loadingInline: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    padding: 15,
    backgroundColor: "#E3F5F1",
    borderRadius: 15,
    marginTop: 15,
  },
  loadingText: {
    color: "#183D3B",
    fontWeight: "700",
    marginTop: 5,
  },
});
