// @ts-nocheck
import { deviceName, deviceHeaders, getDeviceId } from "./device";

test("deviceName riconosce telefono e computer", () => {
  expect(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)")).toBe("iPhone");
  expect(deviceName("Mozilla/5.0 (Linux; Android 14; Pixel 8)")).toBe("Telefono Android");
  expect(deviceName("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("PC Windows");
  expect(deviceName("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)")).toBe("Mac");
  expect(deviceName("")).toBe("Dispositivo");
});

test("device id persistente e header coerenti", () => {
  const first = getDeviceId();
  expect(first).toBeTruthy();
  expect(getDeviceId()).toBe(first);
  expect(deviceHeaders()["X-Flixit-Device-Id"]).toBe(first);
});
