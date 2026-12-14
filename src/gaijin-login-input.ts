export function gaijinLoginInput(values: {
  email: string;
  password: string;
  code: string;
  challenge: string;
}) {
  if (values.challenge) {
    const code = values.code.trim();
    if (code.length < 4 || code.length > 12) throw Error("请输入二次验证码");
    return { challenge: values.challenge, code };
  }
  const email = values.email.trim();
  if (email.length < 3 || email.length > 254) throw Error("请输入 Gaijin 账号或邮箱");
  if (!values.password || values.password.length > 512) throw Error("请输入密码");
  return { email, password: values.password };
}
