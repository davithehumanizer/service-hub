import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button, Loader } from "@mantine/core";
import StandalonePage from "../components/StandalonePage";
import RepairerForm from "./RepairerForm";
import { Repairer, RepairerProposal } from "../models/repairer";
import { repairerService, RepairerRefusal } from "../services/repairerService";
import { translateError } from "../utils/errorTranslation";

type Step = "choose" | "correct" | "remove" | "corrected" | "unchanged" | "removed";

/** The link mailed to a repairer's address: correct its page, or remove it. */
const RepairerClaim = () => {
  const { t } = useTranslation();
  const [token] = useState(() => window.location.hash.slice(1));
  const [repairer, setRepairer] = useState<Repairer | null>(null);
  const [step, setStep] = useState<Step>("choose");
  const [error, setError] = useState<string | null>(token ? null : "INVALID_OR_EXPIRED_TOKEN");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) return;
    repairerService
      .openClaim(token)
      .then(setRepairer)
      .catch((refusal: RepairerRefusal) => setError(refusal.message));
  }, [token]);

  const remove = async () => {
    setBusy(true);
    try {
      await repairerService.removeClaim(token);
      setStep("removed");
    } catch (refusal) {
      setError((refusal as RepairerRefusal).message);
    } finally {
      setBusy(false);
    }
  };

  const correct = async (changes: RepairerProposal) => {
    const changed = await repairerService.correctClaim(token, changes);
    setStep(changed ? "corrected" : "unchanged");
    window.scrollTo(0, 0);
  };

  const done = (key: string) => (
    <div className="mt-6 space-y-4">
      <p className="font-medium text-customgreen-700 dark:text-customgreen-300">{t(key)}</p>
      <Link to="/app/repair-map" className="underline">
        {t("repairerClaim.page.directory")}
      </Link>
    </div>
  );

  return (
    <StandalonePage title={t("repairerClaim.page.title")}>
      {error ? (
        <p className="mt-6 text-red-600 dark:text-red-400">{translateError(error)}</p>
      ) : step === "removed" ? (
        done("repairerClaim.page.removed")
      ) : step === "corrected" ? (
        done("repairerClaim.page.corrected")
      ) : step === "unchanged" ? (
        done("repairerClaim.page.unchanged")
      ) : !repairer ? (
        <div className="mt-6">
          <Loader />
        </div>
      ) : step === "correct" ? (
        <RepairerForm claim={{ repairer, submit: correct, cancel: () => setStep("choose") }} />
      ) : (
        <div className="mt-6 space-y-4">
          <p>
            <span className="font-semibold">{repairer.name}</span>
            <br />
            {[repairer.address, repairer.postal_code, repairer.city].filter(Boolean).join(", ")}
          </p>
          {step === "remove" ? (
            <>
              <p>{t("repairerClaim.page.removeExplain")}</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="default" onClick={() => setStep("choose")}>
                  {t("common.cancel")}
                </Button>
                <Button color="red" onClick={remove} loading={busy}>
                  {t("repairerClaim.page.removeConfirm")}
                </Button>
              </div>
            </>
          ) : (
            <>
              <p>{t("repairerClaim.page.intro")}</p>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => setStep("correct")}>{t("repairerClaim.page.correct")}</Button>
                <Button variant="outline" color="red" onClick={() => setStep("remove")}>
                  {t("repairerClaim.page.remove")}
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </StandalonePage>
  );
};

export default RepairerClaim;
