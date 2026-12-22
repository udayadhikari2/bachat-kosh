declare module "ad-bs-converter" {
  export interface Ad2BsDatePart {
    year: number;
    month: number;
    day: number;
    strMonth?: string;
    strShortMonth?: string;
    strDayOfWeek?: string;
    strShortDayOfWeek?: string;
    dayOfWeek?: number;
    totalDaysInMonth: number;
  }

  export interface Ad2BsResult {
    en: Ad2BsDatePart;
    ne?: Ad2BsDatePart;
    np?: Ad2BsDatePart;
  }

  export interface Bs2AdResult {
    year: number;
    month: number;
    day: number;
    dayOfWeek: number;
    strMonth?: string;
    strDayOfWeek?: string;
  }

  export function ad2bs(date: string): Ad2BsResult;
  export function bs2ad(date: string): Bs2AdResult;
}
