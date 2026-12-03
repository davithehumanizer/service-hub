import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Input, Select } from "@mantine/core";

const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"));

type Props = {
  label: string;
  /** "2023-06", or null when not given. */
  value: string | null;
  /** Null as long as the month or the year is missing. */
  onChange: (value: string | null) => void;
  /** Whether it may be left empty. */
  optional?: boolean;
};

/**
 * A month and a year apart: an input of type month is a bare text field in
 * Firefox and Safari.
 */
const MonthYearSelect = ({ label, value, onChange, optional = false }: Props) => {
  const { t, i18n } = useTranslation();
  const [month, setMonth] = useState<string | null>(value?.slice(5, 7) ?? null);
  const [year, setYear] = useState<string | null>(value?.slice(0, 4) ?? null);
  const thisYear = new Date().getFullYear();
  const years = Array.from(
    { length: thisYear - Math.min(Number(year ?? thisYear), thisYear - 30) + 1 },
    (_, i) => String(thisYear - i),
  );
  const monthName = new Intl.DateTimeFormat(i18n.language, { month: "long", timeZone: "UTC" });

  const change = (nextMonth: string | null, nextYear: string | null) => {
    setMonth(nextMonth);
    setYear(nextYear);
    onChange(nextMonth && nextYear ? `${nextYear}-${nextMonth}` : null);
  };

  return (
    <Input.Wrapper label={label}>
      <div className="grid grid-cols-2 gap-3">
        <Select
          aria-label={t("personalDevices.acquiredMonth")}
          placeholder={t("personalDevices.acquiredMonth")}
          data={MONTHS.map((m) => ({
            value: m,
            label: monthName.format(new Date(Date.UTC(2000, Number(m) - 1, 1))),
          }))}
          value={month}
          onChange={(m) => change(m, year)}
          allowDeselect={optional}
          clearable={optional}
        />
        <Select
          aria-label={t("personalDevices.acquiredYear")}
          placeholder={t("personalDevices.acquiredYear")}
          data={years}
          value={year}
          onChange={(y) => change(month, y)}
          allowDeselect={optional}
          clearable={optional}
        />
      </div>
    </Input.Wrapper>
  );
};

export default MonthYearSelect;
