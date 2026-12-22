import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button } from "@mantine/core";
import StandalonePage from "../components/StandalonePage";
import { AppDispatch, RootState } from "../stores/globalStore";
import { logoutUser } from "../stores/authSlice";
import { accountService } from "../services/accountService";
import { translateError } from "../utils/errorTranslation";

/** The link mailed to delete an account: it says what goes and what stays, then a click does it. */
const DeleteAccount = () => {
  const { t } = useTranslation();
  const dispatch = useDispatch<AppDispatch>();
  const userId = useSelector((state: RootState) => state.auth.user?.id);
  const [token] = useState(() => window.location.hash.slice(1));
  const [deleted, setDeleted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const done = await accountService.confirmDeletion(token);
      // Signed in to the account just deleted: its traces leave this browser too.
      if (userId === done.userId) await dispatch(logoutUser());
      setDeleted(true);
    } catch (code) {
      setError(translateError(String(code)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <StandalonePage title={t("myData.deletion.title")}>
      <div className="mt-6 space-y-4">
        {deleted ? (
          <>
            <p className="font-medium text-customgreen-700 dark:text-customgreen-300">
              {t("myData.deletion.done")}
            </p>
            <Link to="/app/home" className="underline">
              {t("myData.deletion.home")}
            </Link>
          </>
        ) : !token ? (
          <p>{t("errors.INVALID_OR_EXPIRED_TOKEN")}</p>
        ) : (
          <>
            <p>{t("myData.deletion.goes")}</p>
            <p>{t("myData.deletion.stays")}</p>
            <p className="font-medium">{t("myData.deletion.final")}</p>
            {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
            <Button color="red" onClick={confirm} loading={busy}>
              {t("myData.deletion.confirm")}
            </Button>
          </>
        )}
      </div>
    </StandalonePage>
  );
};

export default DeleteAccount;
