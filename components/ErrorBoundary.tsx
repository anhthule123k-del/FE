import React, { Component, ErrorInfo, ReactNode } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { guiLoiClient } from "../services/api";
import { docVanBan } from "../services/speech";

type Props = { children: ReactNode };
type State = { hasError: boolean };

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    docVanBan("Ứng dụng gặp trục trặc. Vui lòng bấm Thử lại hoặc nhờ người thân hỗ trợ.");
    void guiLoiClient(
      new Error(`${error.message}\n${info.componentStack || ""}`),
      "ErrorBoundary"
    );
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Ứng dụng gặp trục trặc</Text>
        <Text style={styles.message}>Vui lòng thử mở lại màn hình. Thông tin kỹ thuật đã được lưu để hỗ trợ xử lý.</Text>
        <TouchableOpacity
          style={styles.button}
          onPress={() => this.setState({ hasError: false })}
        >
          <Text style={styles.buttonText}>Thử lại</Text>
        </TouchableOpacity>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: "center",
    padding: 28,
    backgroundColor: "#F2F7FC",
  },
  title: { fontSize: 24, fontWeight: "800", color: "#225C43", textAlign: "center" },
  message: { fontSize: 17, lineHeight: 25, color: "#455A64", textAlign: "center", marginTop: 12 },
  button: { minHeight: 56, borderRadius: 14, backgroundColor: "#168C83", justifyContent: "center", marginTop: 24 },
  buttonText: { color: "#FFFFFF", fontSize: 18, fontWeight: "800", textAlign: "center" },
});
