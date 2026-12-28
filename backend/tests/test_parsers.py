from datetime import date, datetime, timezone
from decimal import Decimal

from app.ingestion.cryptocom import parse_cryptocom_email
from app.ingestion.myinvestor import (
    is_myinvestor_transfer_email,
    parse_myinvestor_email,
    parse_myinvestor_transfer_email,
)
from app.ingestion.utils import detect_platform

ANONYMIZED_MYINVESTOR_SAMPLE = """
>>>   CONFIRMACIÓN DE OPERACIÓN DE VALORES
DATOS PERSONALES
 	 	Titular   NOMBRE APELLIDO
 	 	 	Cta. asociada   XXXX XXXX XXXX XXXX XXXX 0000	 	Divisa   EUR
País  	 	Cuenta   XXXX-XXXX-XX-XXXXXX0001

DETALLE OPERACIÓN
Mercado	 	Valor
FONDOS EXTR	 	ISHARES DEVELOPED WORLD INDEX S EUR ACC -
Código ISIN: IE000ZYRH0Q7
Sociedad Gestora: BLACKROCK INSTITUTIONAL CASH
Entidad Depositaria:J.P. MORGAN BANK (IRELAND) PUBLIC LIMITED COMPANY

Operación	 	Referencia Operación
SUSCRIPCION I.I.C.	 	162736435/857

Fecha Operación	 	Fecha Valor
02/12/2026	 	04/12/2026

Número de títulos/Participaciones	 	Precio Bruto	 	Importe Bruto
48.20	 	12.4514 EUR	 	600.15 EUR

Comisiones	 	Gastos	 	Tasas e Impuestos
0.00 EUR	 	0.00 EUR	 	0.00 EUR

Spread Aplicado Cambio Divisa
0.00 EUR

Retención Origen	 	Retención Destino	 	Importe Efectivo Neto (1)	 	Tipo de Cambio
0.00 EUR	 	0.00 EUR	 	600.15 EUR	 	1.00 EUR
"""

ANONYMIZED_MYINVESTOR_TRANSFER = ANONYMIZED_MYINVESTOR_SAMPLE.replace(
    "SUSCRIPCION I.I.C.\t \t162736435/857",
    "REEMBOLSO POR TRASPASO I.I.C.\t \t999888777/123",
)

ANONYMIZED_CRYPTOCOM_SAMPLE = """
---------- Forwarded message ---------
From: Crypto.com <no-reply@crypto.com>
Date: Wed, 2 Dec 2026 14:30:00 +0000
Subject: CRO sell request confirmed
To: usuario@example.com

Dear NOMBRE APELLIDO,
You have sold 516.6 CRO for 0.00032893 BTC. You may log in to the Crypto.\u200ccom Wallet App and check the details.
Best regards,
The Crypto.\u200ccom Team
"""


def test_detect_platform_works_on_forwarded_emails():
    assert detect_platform("mi-cuenta@gmail.com", "Fwd: CONFIRMACIÓN DE OPERACIÓN DE VALORES", ANONYMIZED_MYINVESTOR_SAMPLE) == "myinvestor"
    assert detect_platform("otra-cuenta@gmail.com", "RV: CRO sell request confirmed", ANONYMIZED_CRYPTOCOM_SAMPLE) == "cryptocom"


def test_parse_myinvestor_real_format_subscription():
    parsed = parse_myinvestor_email(ANONYMIZED_MYINVESTOR_SAMPLE, "")
    assert parsed.external_id == "myinvestor:162736435/857"
    assert parsed.isin == "IE000ZYRH0Q7"
    assert parsed.asset_name == "ISHARES DEVELOPED WORLD INDEX S EUR ACC"
    assert parsed.tx_type == "buy"
    assert parsed.needs_transfer_pair is False
    assert parsed.trade_date.date() == date(2026, 12, 2)
    assert parsed.value_date == date(2026, 12, 4)
    assert parsed.quantity == Decimal("48.20")
    assert parsed.unit_price == Decimal("12.4514")
    assert parsed.gross_amount == Decimal("600.15")
    assert parsed.fees == Decimal("0.00")
    assert parsed.net_amount_eur == Decimal("600.15")
    assert parsed.currency == "EUR"
    assert parsed.fx_rate_to_eur == Decimal("1.00")


def test_parse_myinvestor_transfer_routes_to_pair_queue():
    parsed = parse_myinvestor_email(ANONYMIZED_MYINVESTOR_TRANSFER, "")
    assert parsed.external_id == "myinvestor:999888777/123"
    assert parsed.tx_type == "transfer_out"
    assert parsed.needs_transfer_pair is True


def test_parse_cryptocom_forwarded_and_forwarding_immune_dedup():
    p1 = parse_cryptocom_email(
        ANONYMIZED_CRYPTOCOM_SAMPLE,
        "",
        received_at=datetime(2026, 12, 3, 10, 0, tzinfo=timezone.utc),
        message_id="forwarded-id-1",
    )
    p2 = parse_cryptocom_email(
        ANONYMIZED_CRYPTOCOM_SAMPLE,
        "",
        received_at=datetime(2026, 12, 5, 18, 0, tzinfo=timezone.utc),
        message_id="forwarded-id-2",
    )
    assert p1.sold_asset == "CRO"
    assert p1.sold_quantity == Decimal("516.6")
    assert p1.received_asset == "BTC"
    assert p1.received_quantity == Decimal("0.00032893")
    # Extracted original forwarded date (2026-12-02 14:30 UTC), NOT forwarding arrival time
    assert p1.trade_date == datetime(2026, 12, 2, 14, 30, tzinfo=timezone.utc)
    # Forwarding twice yields identical external_id
    assert p1.external_id == p2.external_id


ANONYMIZED_MYINVESTOR_IIC_TRANSFER = """
EJECUCION DE UNA ORDEN DE TRASPASO DE IIC
DATOS PERSONALES
 	 	Titular   NOMBRE APELLIDO
 	 	 	Cta. asociada   XXXX XXXX XXXX XXXX XXXX 0000	 	Divisa   EUR
País  	 	Cuenta   XXXX-XXXX-XX-XXXXXX0001

Referencia Traspaso	 	 
0232130414549	 	 

Valor (Fondo Reembolsado)	 	Valor (Fondo Suscrito)
MSCI WORLD INDEX P ACC EUR
Código ISIN: IE00BYX5NX33
Entidad Gestora: FIDELITY UCITS II ICAV
Entidad Comercializadora: BANCO INVERSIS, S.A.	 	ISHARES DEVELOPED WRD IN S EUR
Código ISIN: IE000ZYRH0Q7
Entidad Gestora: BLACKROCK INSTITUTIONAL CASH
Entidad Comercializadora: BANCO INVERSIS, S.A.

DETALLE OPERACIÓN
Operación	 	 
SUSCR.POR TRASPASO I	 	 

Fecha Operación	 	Fecha Valor	 	 	 	 
03/10/2025	 	02/10/2025	 	 	 	 

Número de Participaciones	 	Valor Liquidativo	 	Importe Bruto
77.92	 	10.41 EUR	 	811.04 EUR

Comisiones	 	Gastos	 	Importe Neto
0.00 EUR	 	0.00 EUR	 	811.04 EUR
"""


def test_parse_myinvestor_iic_transfer_email():
    subj = "Fwd: EJECUCION DE UNA ORDEN DE TRASPASO DE IIC ISHARES DEVELOPED WRD IN S EUR"
    assert detect_platform("mi-cuenta@gmail.com", subj, ANONYMIZED_MYINVESTOR_IIC_TRANSFER) == "myinvestor"
    assert is_myinvestor_transfer_email(subj, ANONYMIZED_MYINVESTOR_IIC_TRANSFER, "") is True

    tr = parse_myinvestor_transfer_email(ANONYMIZED_MYINVESTOR_IIC_TRANSFER, "")
    assert tr.transfer_ref == "0232130414549"
    assert tr.leg == "in"
    assert tr.source_isin == "IE00BYX5NX33"
    assert tr.source_name == "MSCI WORLD INDEX P ACC EUR"
    assert tr.dest_isin == "IE000ZYRH0Q7"
    assert tr.dest_name == "ISHARES DEVELOPED WRD IN S EUR"
    assert tr.trade_date.date() == date(2025, 10, 3)
    assert tr.value_date == date(2025, 10, 2)
    assert tr.quantity == Decimal("77.92")
    assert tr.unit_price == Decimal("10.41")
    assert tr.net_amount_eur == Decimal("811.04")
    assert tr.fees == Decimal("0.00")
