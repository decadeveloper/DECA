"use client";
import { Button } from "@/components/ui/button";
export const PrintButton = () => <Button type="button" variant="secondary" onClick={() => window.print()} className="print:hidden">Print or save as PDF</Button>;
