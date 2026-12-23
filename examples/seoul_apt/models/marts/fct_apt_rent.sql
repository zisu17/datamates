-- 전월세 계약 한 건이 한 행. 원천에 전세·월세 구분이 없어, 월세가 0이면 전세로 본다.
select
    r.rent_key,
    r.sigungu_code,
    g.sigungu_name,
    r.legal_dong,
    r.apt_name,
    {{ normalize_apt_name('r.apt_name') }}                      as apt_key,
    r.build_year,
    r.deal_date,
    cast(date_trunc('month', r.deal_date) as date)              as deal_month,
    {{ is_provisional('r.deal_date') }}                         as is_provisional,
    r.exclusive_area_m2,
    {{ area_band('r.exclusive_area_m2') }}                      as area_band,
    r.deposit_manwon,
    r.monthly_rent_manwon,
    case when coalesce(r.monthly_rent_manwon, 0) = 0 then '전세' else '월세' end as rent_type,
    -- 월세를 전세로 환산한 보증금 = 보증금 + 연 월세 ÷ 전월세전환율
    cast(coalesce(r.deposit_manwon, 0) + coalesce(r.monthly_rent_manwon, 0) * 1200 / {{ var('jeonse_conversion_rate') }}
         as decimal(18, 2))                                     as deposit_equiv_manwon,
    r.contract_type,
    r.renewal_right_used,
    r.floor_no,
    r.ingested_at
from {{ ref('stg_apt_rent') }} r
left join {{ ref('dim_region') }} g on g.sigungu_code = r.sigungu_code
