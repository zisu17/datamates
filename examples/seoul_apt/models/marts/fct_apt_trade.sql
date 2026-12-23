-- 매매 거래 한 건이 한 행. 평단가·면적대처럼 되풀이해 쓰는 해석을 여기서 한 번만 정한다.
-- 해제 거래는 지우지 않고 표시만 한다 — 지우면 해제율을 셀 수 없다.
select
    t.trade_key,
    t.sigungu_code,
    g.sigungu_name,
    t.legal_dong,
    t.apt_name,
    {{ normalize_apt_name('t.apt_name') }}                      as apt_key,
    t.build_year,
    t.deal_date,
    cast(date_trunc('month', t.deal_date) as date)              as deal_month,
    {{ is_provisional('t.deal_date') }}                         as is_provisional,
    t.exclusive_area_m2,
    {{ area_band('t.exclusive_area_m2') }}                      as area_band,
    t.deal_amount_manwon,
    -- 1평 = 3.3058㎡
    cast(t.deal_amount_manwon * 3.3058 / nullif(t.exclusive_area_m2, 0) as decimal(18, 2)) as price_per_pyeong,
    t.floor_no,
    t.deal_type,
    t.is_cancelled,
    t.cancel_date,
    t.ingested_at
from {{ ref('stg_apt_trade') }} t
left join {{ ref('dim_region') }} g on g.sigungu_code = t.sigungu_code
