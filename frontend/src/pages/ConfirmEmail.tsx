import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button } from "@mantine/core";
import StandalonePage from "../components/StandalonePage";
import { AppDispatch, RootState } from "../stores/globalStore";
import { checkAuth } from "../stores/authSlice";
import { accountService } from "../services/accountService";
import { translateError } from "../utils/errorTranslation";

/**
 * The link mailed to a new address. A click, not the page's opening, makes
 * the change: a mail scanner opening links must not do it.
 */
const ConfirmEmail = () => {
  const { t } = useTranslation();
  const dispatch = useDispatch<AppDispatch>();
  const signedIn = useSelector((state: RootState) => Boolean(state.auth.user));
  const [token] = useState(() => window.location.hash.slice(1));
  const [email, setEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      setEmail((await accountService.confirmEmailChange(token)).email);
      if (signedIn) dispatch(checkAuth());
    } catch (code) {
      setError(translateError(String(code)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <StandalonePage title={t("myData.confirmEmail.title")}>
      <div className="mt-6 space-y-4">
        {email ? (
          <>
            <p className="font-medium text-customgreen-700 dark:text-customgreen-300">
              {t("myData.confirmEmail.done", { email })}
            </p>
            <Link to={signedIn ? "/app/my-data" : "/login"} className="underline">
              {signedIn ? t("myData.title") : t("auth.resetPassword.goToLogin")}
            </Link>
          </>
        ) : !token ? (
          <p>{t("errors.INVALID_OR_EXPIRED_TOKEN")}</p>
        ) : (
          <>
            <p>{t("myData.confirmEmail.text")}</p>
            {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
            <Button onClick={confirm} loading={busy}>
              {t("myData.confirmEmail.button")}
            </Button>
          </>
        )}
      </div>
    </StandalonePage>
  );
};

export default ConfirmEmail;
