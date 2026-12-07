import { describe, expect, it } from "vitest";
import { pct, signAliyun } from "../supabase/functions/send-sms/aliyun";

describe("短信钩子：阿里云签名", () => {
  it("与阿里云文档示例的签名一致", async () => {
    // 阿里云 OpenAPI「V2 版本 RPC 风格签名机制」文档示例（AccessKeySecret = testsecret）
    const params = {
      AccessKeyId: "testid", Action: "DescribeDedicatedHosts", Format: "JSON", RegionId: "cn-beijing",
      SignatureMethod: "HMAC-SHA1", SignatureNonce: "edb2b34af0af9a6d14deaf7c1a5315eb", SignatureVersion: "1.0",
      Timestamp: "2023-03-13T08:34:30Z", Version: "2014-05-26",
    };
    const { signature } = await signAliyun(params, "testsecret");
    expect(signature).toBe("9NaGiOspFP5UPcwX8Iwt2YJXXuk=");
  });
  it("按 RFC 3986 编码", () => {
    expect(pct("a b*c~")).toBe("a%20b%2Ac~");
  });
});
