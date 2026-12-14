
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { guiLoiClient } from "./api";

// ========================================
// 1. CẤU HÌNH HIỂN THỊ THÔNG BÁO
// ========================================

if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

// ========================================
// 2. TẠO KÊNH THÔNG BÁO ANDROID
// ========================================

export const taoKenhThongBao = async () => {
  if (Platform.OS !== "android") return;

  await Notifications.setNotificationChannelAsync("nhac-thuoc", {
    name: "Nhắc uống thuốc",
    description: "Thông báo nhắc người dùng uống thuốc đúng giờ",
    importance: 5, // AndroidImportance.MAX
    vibrationPattern: [0, 250, 250, 250],
    lightColor: "#2675C7",
    sound: "default",
    enableVibrate: true,
    showBadge: false,
  });
};

// ========================================
// 3. XIN QUYỀN THÔNG BÁO
// ========================================

export const xinQuyenThongBao = async (): Promise<boolean> => {
  try {
    await taoKenhThongBao();

    const hienTai = await Notifications.getPermissionsAsync();
    let status = hienTai.status;

    if (status !== "granted") {
      const ketQua = await Notifications.requestPermissionsAsync();
      status = ketQua.status;
    }

    return status === "granted";
  } catch (error) {
    console.log("Lỗi xin quyền thông báo:", error);
    void guiLoiClient(error, "notification permission");
    return false;
  }
};

// ========================================
// 4. KIỂU DỮ LIỆU NHẮC THUỐC
// ========================================

export type DuLieuNhacThuoc = {
  thuocId?: string;
  tenThuoc: string;
  soLuong: string;
  gio: string;
  thongTin?: string;
  thuTrongTuan?: number[] | null;
  ngayBatDau?: string;
};

export type DuLieuThongBao = {
  thuocId?: string;
  tenThuoc?: string;
  gio?: string;
  soLuong?: string;
  thongTin?: string;
  happyCareNhacThuoc?: boolean;
  scheduleDay?: number | "daily";
};

// ========================================
// 5. TẠO LỊCH NHẮC UỐNG THUỐC HẰNG NGÀY
// ========================================

export const datLichNhacThuoc = async ({
  thuocId,
  tenThuoc,
  soLuong,
  gio,
  thongTin,
  thuTrongTuan,
  ngayBatDau,
}: DuLieuNhacThuoc): Promise<string> => {
  try {
    if (!tenThuoc.trim()) {
      throw new Error("Tên thuốc không được để trống.");
    }

    const hopLe = /^([01]\d|2[0-3]):[0-5]\d$/.test(gio);

    if (!hopLe) {
      throw new Error("Giờ uống thuốc không hợp lệ.");
    }

    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    if (ngayBatDau && ngayBatDau > today) return "";

    const duocCapQuyen = await xinQuyenThongBao();

    if (!duocCapQuyen) {
      throw new Error("Ứng dụng chưa được cấp quyền thông báo.");
    }

    const [hour, minute] = gio.split(":").map(Number);

    const days = [...new Set(thuTrongTuan || [])].filter(
      (day) => Number.isInteger(day) && day >= 0 && day <= 6
    );
    const isDaily = !days.length || days.length === 7;
    const scheduleDays: (number | "daily")[] = isDaily ? ["daily"] : days;
    const ids = await Promise.all(scheduleDays.map((scheduleDay) => {
      const content = {
        title: "💊 HappyCare - Đến giờ uống thuốc",
        body: `Đã đến giờ uống ${tenThuoc}. Liều dùng: ${soLuong}. Chạm để xác nhận uống thuốc.`,
        sound: "default" as const,
        priority: Notifications.AndroidNotificationPriority.MAX,
        data: {
          thuocId,
          tenThuoc,
          gio,
          soLuong,
          thongTin,
          happyCareNhacThuoc: true,
          scheduleDay,
        },
      };
      if (scheduleDay === "daily") {
        return Notifications.scheduleNotificationAsync({
          content,
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DAILY,
            hour,
            minute,
            ...(Platform.OS === "android" ? { channelId: "nhac-thuoc" } : {}),
          },
        });
      }
      return Notifications.scheduleNotificationAsync({
        content,
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
          weekday: scheduleDay === 0 ? 1 : scheduleDay + 1,
          hour,
          minute,
          ...(Platform.OS === "android" ? { channelId: "nhac-thuoc" } : {}),
        },
      });
    }));

    console.log(
      `Đã tạo lịch nhắc thuốc: ${tenThuoc} - ${gio}`,
      ids
    );

    return ids.join(",");
  } catch (error) {
    console.log("Lỗi tạo lịch nhắc thuốc:", error);
    void guiLoiClient(error, "schedule notification");
    throw error;
  }
};

// ========================================
// 6. LẮNG NGHE KHI NGƯỜI DÙNG CHẠM THÔNG BÁO
// ========================================

export const langNgheChamThongBao = (
  callback: (data: DuLieuThongBao) => void
) => {
  const subscription =
    Notifications.addNotificationResponseReceivedListener(
      (response) => {
        const data = response.notification.request.content
          .data as DuLieuThongBao;

        if (data?.happyCareNhacThuoc === true) {
          console.log("Người dùng đã chạm thông báo thuốc:", data);
          callback(data);
        }
      }
    );

  return subscription;
};

// ========================================
// 7. LẤY THÔNG BÁO ĐƯỢC CHẠM KHI APP ĐANG TẮT
// ========================================

export const layThongBaoMoCuoiCung = async (): Promise<DuLieuThongBao | null> => {
  try {
    const response =
      await Notifications.getLastNotificationResponseAsync();

    if (!response) return null;

    const data = response.notification.request.content
      .data as DuLieuThongBao;

    if (data?.happyCareNhacThuoc !== true) {
      return null;
    }

    console.log("Thông báo mở ứng dụng:", data);

    return data;
  } catch (error) {
    console.log("Lỗi lấy thông báo đã mở:", error);
    return null;
  }
};

// ========================================
// 8. HỦY MỘT LỊCH THÔNG BÁO THEO ID
// ========================================

export const huyLichNhacThuoc = async (
  id: string
): Promise<void> => {
  try {
    await Notifications.cancelScheduledNotificationAsync(id);
    console.log("Đã hủy lịch thông báo:", id);
  } catch (error) {
    console.log("Lỗi hủy lịch thông báo:", error);
  }
};

// ========================================
// 9. HỦY TẤT CẢ LỊCH THÔNG BÁO
// ========================================

export const huyTatCaLichNhacThuoc = async (): Promise<void> => {
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
    console.log("Đã hủy tất cả lịch thông báo.");
  } catch (error) {
    console.log("Lỗi hủy tất cả thông báo:", error);
  }
};

// ========================================
// 10. LẤY DANH SÁCH LỊCH ĐÃ ĐẶT
// ========================================

export const layDanhSachLichNhac = async () => {
  try {
    return await Notifications.getAllScheduledNotificationsAsync();
  } catch (error) {
    console.log("Lỗi lấy danh sách lịch thông báo:", error);
    return [];
  }
};

// ========================================
// 11. HỦY LỊCH THEO TÊN THUỐC VÀ GIỜ UỐNG
// ========================================

export const huyLichTheoTenVaGio = async (
  tenThuoc: string,
  gio: string
): Promise<void> => {
  try {
    const danhSach =
      await Notifications.getAllScheduledNotificationsAsync();

    const tenCanTim = tenThuoc.trim().toLowerCase();

    for (const item of danhSach) {
      const data = item.content.data as DuLieuThongBao;

      if (
        data?.happyCareNhacThuoc === true &&
        data.tenThuoc?.trim().toLowerCase() === tenCanTim &&
        data.gio === gio
      ) {
        await Notifications.cancelScheduledNotificationAsync(
          item.identifier
        );

        console.log(`Đã hủy lịch cũ: ${tenThuoc} - ${gio}`);
      }
    }
  } catch (error) {
    console.log("Lỗi hủy lịch theo tên và giờ:", error);
  }
};

// ========================================
// 12. ĐỒNG BỘ TỰ ĐỘNG LỊCH NHẮC TỪ BACKEND VỀ MÁY BỆNH NHÂN
// (Giúp thuốc do Người thân nhập từ xa tự động đổ chuông trên máy Bệnh nhân)
// ========================================

export const dongBoLichNhacTuServer = async (
  danhSachThuocServer: {
    id: string;
    tenThuoc: string;
    lieuDung?: string;
    soLuong?: string;
    gioUong: string;
    ngayBatDau?: string;
    thuTrongTuan?: number[] | null;
  }[]
): Promise<void> => {
  if (Platform.OS === "web") return;

  try {
    const duocCapQuyen = await xinQuyenThongBao();
    if (!duocCapQuyen) return;

    const lichHienTai =
      await Notifications.getAllScheduledNotificationsAsync();

    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const expectedByMedication = new Map<string, Set<string>>();
    for (const medication of danhSachThuocServer) {
      if (medication.ngayBatDau && medication.ngayBatDau > today) continue;
      const days = [...new Set(medication.thuTrongTuan || [])].filter(
        (day) => Number.isInteger(day) && day >= 0 && day <= 6
      );
      const scheduleDays: (number | "daily")[] =
        !days.length || days.length === 7 ? ["daily"] : days;
      const medicationKey = `${medication.id}|${String(medication.gioUong).slice(0, 5)}`;
      expectedByMedication.set(
        medicationKey,
        new Set(scheduleDays.map((day) => `${medicationKey}|${day}`))
      );
    }

    const existingByMedication = new Map<string, { id: string; key: string }[]>();
    const seenScheduleKeys = new Set<string>();
    for (const item of lichHienTai) {
      const data = item.content.data as DuLieuThongBao;
      if (data?.happyCareNhacThuoc !== true) continue;

      const medicationKey = `${String(data.thuocId || "")}|${String(data.gio || "").slice(0, 5)}`;
      const scheduleDay = data.scheduleDay ?? "daily";
      const key = `${medicationKey}|${scheduleDay}`;
      const expected = expectedByMedication.get(medicationKey);
      if (!expected?.has(key) || seenScheduleKeys.has(key)) {
        await Notifications.cancelScheduledNotificationAsync(item.identifier);
      } else {
        seenScheduleKeys.add(key);
        const entries = existingByMedication.get(medicationKey) || [];
        entries.push({ id: item.identifier, key });
        existingByMedication.set(medicationKey, entries);
      }
    }

    for (const thuoc of danhSachThuocServer) {
      const gio = String(thuoc.gioUong || "").slice(0, 5);
      const medicationKey = `${thuoc.id}|${gio}`;
      const expected = expectedByMedication.get(medicationKey);
      if (!expected || !/^([01]\d|2[0-3]):[0-5]\d$/.test(gio)) continue;
      const existing = existingByMedication.get(medicationKey) || [];
      const foundKeys = new Set(existing.map((entry) => entry.key));
      if ([...expected].every((key) => foundKeys.has(key))) continue;

      for (const entry of existing) {
        await Notifications.cancelScheduledNotificationAsync(entry.id);
      }
      await datLichNhacThuoc({
        thuocId: thuoc.id,
        tenThuoc: thuoc.tenThuoc.trim(),
        soLuong: thuoc.soLuong?.trim() || thuoc.lieuDung?.trim() || "Theo chỉ định",
        gio,
        ngayBatDau: thuoc.ngayBatDau,
        thuTrongTuan: thuoc.thuTrongTuan,
      });
    }
  } catch (error) {
    console.log("Lỗi đồng bộ lịch nhắc thuốc:", error);
    void guiLoiClient(error, "sync medication reminders");
  }
};

// ========================================
// 13. KIỂM TRA THÔNG BÁO SAU 10 GIÂY
// ========================================

export const testThongBao = async (): Promise<string> => {
  try {
    const duocCapQuyen = await xinQuyenThongBao();

    if (!duocCapQuyen) {
      throw new Error("Bạn chưa cấp quyền thông báo cho HappyCare.");
    }

    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title: "🔔 HappyCare kiểm tra thông báo",
        body: "Thông báo thử hoạt động thành công! 💚",
        sound: "default",
        priority: Notifications.AndroidNotificationPriority.MAX,
        data: {
          happyCareTest: true,
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: 10,
        repeats: false,
        ...(Platform.OS === "android"
          ? { channelId: "nhac-thuoc" }
          : {}),
      },
    });

    console.log("Đã đặt thông báo thử sau 10 giây:", id);

    return id;
  } catch (error) {
    console.log("Lỗi kiểm tra thông báo:", error);
    throw error;
  }
};
