-- 단지·면적대별 매매가와 전세가 비교. 한 행이 (기간, 단지, 면적대) 하나다.
--
-- 매매 자료에는 단지 번호가 없어 자치구·법정동·표기를 맞춘 단지명·면적대·건축연도로 잇는다.
-- 표본이 적은 단지는 중위값을 믿을 수 없어, 매매와 전세가 각각 {{ var('gap_min_samples') }}건 이상인 것만 남긴다.
-- 기간(6·12·24개월)은 필터가 아니라 행으로 펼쳐 둔다 — 중위값은 기간마다 따로 계산해야 한다.
{% set key = ['window_months', 'sigungu_code', 'legal_dong', 'apt_key', 'area_band', 'build_year'] %}
with win as (
    select explode(array({{ var('gap_windows') | join(', ') }})) as window_months
),

trade as (
    select {{ key | join(', ') }}, max(apt_name) as apt_name, median(deal_amount_manwon) as trade_median, count(*) as trade_n
    from {{ ref('fct_apt_trade') }}
    join win on deal_date >= add_months(current_date(), -window_months)
    where not is_cancelled and apt_key is not null and area_band is not null and deal_amount_manwon is not null
    group by all
),

jeonse as (
    select {{ key | join(', ') }}, median(deposit_manwon) as jeonse_median, count(*) as jeonse_n
    from {{ ref('fct_apt_rent') }}
    join win on deal_date >= add_months(current_date(), -window_months)
    where rent_type = '전세' and apt_key is not null and area_band is not null and deposit_manwon is not null
    group by all
)

select
    {{ dbt_utils.generate_surrogate_key(key) }}                 as gap_key,
    {{ key | join(',\n    ') }},
    t.apt_name,
    cast(t.trade_median as bigint)                              as trade_median_manwon,
    cast(j.jeonse_median as bigint)                             as jeonse_median_manwon,
    {{ jeonse_ratio('j.jeonse_median', 't.trade_median') }}     as jeonse_ratio,
    cast(t.trade_median - j.jeonse_median as bigint)            as gap_manwon,
    t.trade_n                                                   as trade_count,
    j.jeonse_n                                                  as jeonse_count
from trade t
join jeonse j using ({{ key | join(', ') }})
where t.trade_n >= {{ var('gap_min_samples') }} and j.jeonse_n >= {{ var('gap_min_samples') }}
