
import React, { useEffect, useRef } from "react";
import { Platform } from "react-native";
import { Stack, useRouter } from "expo-router";
import * as Notifications from "expo-notifications";
import { AuthProvider, useAuth } from "../services/auth";
import { dangKyPushToken } from "../services/registerPushNotifications";
import ErrorBoundary from "../components/ErrorBoundary";
import { guiLoiClient } from "../services/api";

function RootNavigator() {
  const router = useRouter();
  const { user, benhNhanDangChon } = useAuth();
  const daXuLyRef = useRef<string | null>(null);
  const daDangKyPushRef = useRef<string | null>(null);

  // Tự động đăng ký Expo Push Token khi người dùng đã chọn hồ sơ bệnh nhân
  useEffect(() => {
    if (Platform.OS === "web") return;
    if (!user?.ID || !benhNhanDangChon?.THONGTIN_ID) return;

    const pushKey = `${user.ID}_${benhNhanDangChon.THONGTIN_ID}`;
    if (daDangKyPushRef.current === pushKey) return;

    daDangKyPushRef.current = pushKey;
    dangKyPushToken(benhNhanDangChon.THONGTIN_ID).catch((err) => {
      console.log("Lỗi đăng ký push token:", err);
      void guiLoiClient(err, "push token registration");
      daDangKyPushRef.current = null;
    });
  }, [user?.ID, benhNhanDangChon?.THONGTIN_ID]);

  useEffect(() => {
    if (Platform.OS === "web") return;

    const moManHinhXacNhan = (
      response: Notifications.NotificationResponse
    ) => {
      const notification = response.notification.request;
      const data = notification.content.data as {
        happyCareNhacThuoc?: boolean;
        thuocId?: string;
        tenThuoc?: string;
        gio?: string;
        loai?: string;
        type?: string;
      };

      const notificationId = notification.identifier;

      if (daXuLyRef.current === notificationId) {
        return;
      }

      if (data?.happyCareNhacThuoc === true) {
        daXuLyRef.current = notificationId;

        router.push({
          pathname: "/(tabs)/DanhSachThuoc",
          params: {
            tuThongBao: "true",
            thuocId: String(data.thuocId || ""),
            tenThuoc: String(data.tenThuoc || ""),
            gio: String(data.gio || ""),
          },
        });
        return;
      }

      if (data?.type === "MEDICATION_HELP") {
        daXuLyRef.current = notificationId;
        router.push("/(tabs)/DanhSachThuoc");
        return;
      }

      if (
        data?.loai === "KHAN_CAP" ||
        data?.loai === "QUEN_THUOC" ||
        data?.loai === "DAU_HIEU_BAT_THUONG" ||
        data?.loai === "LIEN_KET"
      ) {
        daXuLyRef.current = notificationId;
        router.push("/(tabs)/CanhBao");
        return;
      }

      if (data?.loai === "CAP_NHAT_THUOC") {
        daXuLyRef.current = notificationId;
        router.push("/(tabs)/DanhSachThuoc");
      }
    };

    // Người dùng chạm thông báo khi app đang mở hoặc chạy nền
    const subscription =
      Notifications.addNotificationResponseReceivedListener(
        moManHinhXacNhan
      );

    // Người dùng chạm thông báo để mở app từ trạng thái đã đóng
    Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (response) {
          moManHinhXacNhan(response);
        }
      })
      .catch((error) => {
        console.log("Lỗi đọc thông báo gần nhất:", error);
        void guiLoiClient(error, "read initial notification");
      });

    return () => {
      subscription.remove();
    };
  }, [router]);

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="login" />
      <Stack.Screen name="verify-otp" />
      <Stack.Screen name="chon-benh-nhan" />
      <Stack.Screen name="MaBenhNhan" />
      <Stack.Screen name="ThongTinChiTiet" />
      <Stack.Screen name="ChinhSuaThongTin" />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="modal" />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <RootNavigator />
      </AuthProvider>
    </ErrorBoundary>
  );
}
